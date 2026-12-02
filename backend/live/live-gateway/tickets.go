package main

// Short-lived, single-use tickets for opening a live stream. The API gateway has already verified the
// customer's JWT when the ticket is requested; the WebSocket itself carries only the ticket.

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"sync"
	"time"

	"github.com/redis/go-redis/v9"
)

type ticket struct {
	AccountID string `json:"account_id"`
	SessionID string `json:"session_id"`
	Lang      string `json:"lang"`
}

type ticketStore interface {
	put(ctx context.Context, key string, t ticket, ttl time.Duration) error
	// take returns the ticket and deletes it, so it opens one stream only.
	take(ctx context.Context, key string) (ticket, bool, error)
	ping(ctx context.Context) error
}

func newTicketKey() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

// memoryTickets is for a single instance (local runs and tests).
type memoryTickets struct {
	mu    sync.Mutex
	items map[string]memoryTicket
}

type memoryTicket struct {
	t       ticket
	expires time.Time
}

func newMemoryTickets() *memoryTickets { return &memoryTickets{items: map[string]memoryTicket{}} }

func (m *memoryTickets) put(_ context.Context, key string, t ticket, ttl time.Duration) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	now := time.Now()
	for k, v := range m.items {
		if now.After(v.expires) {
			delete(m.items, k)
		}
	}
	m.items[key] = memoryTicket{t, now.Add(ttl)}
	return nil
}

func (m *memoryTickets) take(_ context.Context, key string) (ticket, bool, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	v, ok := m.items[key]
	delete(m.items, key)
	if !ok || time.Now().After(v.expires) {
		return ticket{}, false, nil
	}
	return v.t, true, nil
}

func (m *memoryTickets) ping(context.Context) error { return nil }

// redisTickets lets any replica accept a ticket issued by another; GETDEL keeps it single-use.
type redisTickets struct{ c *redis.Client }

func (r redisTickets) put(ctx context.Context, key string, t ticket, ttl time.Duration) error {
	raw, _ := json.Marshal(t)
	return r.c.Set(ctx, "live:ticket:"+key, raw, ttl).Err()
}

func (r redisTickets) take(ctx context.Context, key string) (ticket, bool, error) {
	raw, err := r.c.GetDel(ctx, "live:ticket:"+key).Bytes()
	if err == redis.Nil {
		return ticket{}, false, nil
	}
	if err != nil {
		return ticket{}, false, err
	}
	var t ticket
	if err := json.Unmarshal(raw, &t); err != nil {
		return ticket{}, false, err
	}
	return t, true, nil
}

func (r redisTickets) ping(ctx context.Context) error { return r.c.Ping(ctx).Err() }
