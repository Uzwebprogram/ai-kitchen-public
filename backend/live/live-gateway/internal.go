package main

// Clients for the services the Live Gateway talks to: Kitchen (owner of the confirmed session state)
// and AI Core (the assistant). Both are reached with the internal token; Kitchen also gets the
// account the ticket was issued to, so it applies its own ownership check.

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"time"
)

type upstream struct {
	base  string
	token string
	http  *http.Client
}

// reply is a decoded upstream answer: the HTTP status and the JSON body.
type reply struct {
	Status int
	Body   map[string]any
}

// errorCode returns error.code from an error envelope, or "".
func (r reply) errorCode() string {
	if e, ok := r.Body["error"].(map[string]any); ok {
		s, _ := e["code"].(string)
		return s
	}
	return ""
}

func (r reply) errorDetails() map[string]any {
	if e, ok := r.Body["error"].(map[string]any); ok {
		d, _ := e["details"].(map[string]any)
		return d
	}
	return nil
}

func (u upstream) do(ctx context.Context, method, path string, headers map[string]string, body any) (reply, error) {
	var payload io.Reader
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			return reply{}, err
		}
		payload = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, u.base+path, payload)
	if err != nil {
		return reply{}, err
	}
	req.Header.Set("X-Internal-Token", u.token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := u.http.Do(req)
	if err != nil {
		return reply{}, err
	}
	defer res.Body.Close()
	out := reply{Status: res.StatusCode}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4<<20)).Decode(&out.Body); err != nil && err != io.EOF {
		return reply{}, fmt.Errorf("decode %s: %w", path, err)
	}
	return out, nil
}

type kitchen struct{ upstream }

func (k kitchen) session(ctx context.Context, account, id, lang string) (reply, error) {
	return k.do(ctx, http.MethodGet, "/v1/me/cooking-sessions/"+id, map[string]string{"X-Account-Id": account, "Accept-Language": lang}, nil)
}

func (k kitchen) act(ctx context.Context, account, id, lang string, action map[string]any) (reply, error) {
	return k.do(ctx, http.MethodPost, "/v1/me/cooking-sessions/"+id+"/actions", map[string]string{"X-Account-Id": account, "Accept-Language": lang}, action)
}

// recipe is the published recipe card (name, servings, ingredients) the assistant answers from.
func (k kitchen) recipe(ctx context.Context, slug, lang string) (reply, error) {
	return k.do(ctx, http.MethodGet, "/v1/recipes/"+url.PathEscape(slug), map[string]string{"Accept-Language": lang}, nil)
}

type aiCore struct{ upstream }

func (a aiCore) nextStep(ctx context.Context, lang string, payload map[string]any) (reply, error) {
	return a.do(ctx, http.MethodPost, "/internal/v1/cooking/next-step", map[string]string{"Accept-Language": lang}, payload)
}

// derivedID turns parts into a stable UUID-shaped id (version 5 layout), so a retried request maps
// to the same AI call and the same Kitchen action and is never charged or applied twice.
func derivedID(parts ...string) string {
	h := sha256.New()
	for _, p := range parts {
		h.Write([]byte(p))
		h.Write([]byte{0})
	}
	b := h.Sum(nil)[:16]
	b[6] = (b[6] & 0x0f) | 0x50
	b[8] = (b[8] & 0x3f) | 0x80
	s := hex.EncodeToString(b)
	return s[0:8] + "-" + s[8:12] + "-" + s[12:16] + "-" + s[16:20] + "-" + s[20:32]
}

func newHTTPClient(timeout time.Duration) *http.Client {
	return &http.Client{Timeout: timeout}
}
