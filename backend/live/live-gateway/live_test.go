package main

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
)

const (
	token   = "test-internal-token-0123456789abcdef"
	account = "0193a8f0-0000-7000-8000-000000000001"
	session = "0193a8f0-0000-7000-8000-0000000000aa"
)

// fakeKitchen keeps one session with a version and applies advance like Kitchen does.
type fakeKitchen struct {
	mu      sync.Mutex
	version int
	step    int
	status  string
	actions []map[string]any
	seen    map[string]bool
}

func (k *fakeKitchen) snapshot() map[string]any {
	return map[string]any{"id": session, "status": k.status, "version": k.version, "current_step": k.step,
		"recipe": map[string]any{"allergens": []string{}},
		"steps":  []map[string]any{{"position": 1, "title": "Piyoz", "body": "Toʻgʻrang"}, {"position": 2, "title": "Goʻsht", "body": "Qovuring"}, {"position": 3, "title": "Guruch", "body": "Qoʻshing"}}}
}

func (k *fakeKitchen) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	k.mu.Lock()
	defer k.mu.Unlock()
	if r.Header.Get("X-Internal-Token") != token || r.Header.Get("X-Account-Id") != account || !strings.Contains(r.URL.Path, session) {
		writeJSON(w, 404, map[string]any{"error": map[string]any{"code": "NOT_FOUND"}})
		return
	}
	if r.Method == http.MethodGet {
		writeJSON(w, 200, k.snapshot())
		return
	}
	var a map[string]any
	_ = json.NewDecoder(r.Body).Decode(&a)
	k.actions = append(k.actions, a)
	id := a["action_id"].(string)
	if k.seen[id] {
		writeJSON(w, 200, map[string]any{"applied": false, "session": k.snapshot()})
		return
	}
	if int(a["base_version"].(float64)) != k.version {
		writeJSON(w, 409, map[string]any{"error": map[string]any{"code": "VERSION_CONFLICT", "details": map[string]any{"current_version": k.version, "session": k.snapshot()}}})
		return
	}
	k.seen[id] = true
	if a["type"] == "advance" {
		k.step++
	}
	k.version++
	writeJSON(w, 200, map[string]any{"applied": true, "session": k.snapshot()})
}

// fakeAI answers "next" with an advance, can be held to simulate a slow model, and can run out of quota.
type fakeAI struct {
	mu    sync.Mutex
	calls []map[string]any
	hold  chan struct{}
	quota bool
}

func (a *fakeAI) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	_ = json.NewDecoder(r.Body).Decode(&body)
	a.mu.Lock()
	a.calls = append(a.calls, body)
	hold, quota := a.hold, a.quota
	a.mu.Unlock()
	if hold != nil {
		select {
		case <-hold:
		case <-r.Context().Done():
			return
		}
	}
	if quota {
		writeJSON(w, 429, map[string]any{"error": map[string]any{"code": "QUOTA_EXCEEDED", "details": map[string]any{"limit": 5, "allowed_mode": "manual"}}})
		return
	}
	recipe := body["recipe"].(map[string]any)
	current := int(recipe["current_step"].(float64))
	obs := body["observation"].(map[string]any)
	text, _ := obs["text"].(string)
	if obs["type"] == "frame" || strings.Contains(text, "next") {
		writeJSON(w, 200, map[string]any{"status": "ok", "observation": map[string]any{"confidence": 0.9},
			"suggestion": map[string]any{"action": "advance", "step_index": current + 1, "text": "…"}, "reason": nil})
		return
	}
	writeJSON(w, 200, map[string]any{"status": "ok", "observation": map[string]any{"confidence": 0.8},
		"suggestion": map[string]any{"action": "answer", "step_index": current, "text": "Piyozni mayda toʻgʻrang."}, "reason": nil})
}

type rig struct {
	t       *testing.T
	kitchen *fakeKitchen
	ai      *fakeAI
	srv     *httptest.Server
}

func newRig(t *testing.T) *rig {
	k := &fakeKitchen{version: 1, step: 1, status: "active", seen: map[string]bool{}}
	a := &fakeAI{}
	ks, as := httptest.NewServer(k), httptest.NewServer(a)
	t.Cleanup(ks.Close)
	t.Cleanup(as.Close)
	cfg := config{internalToken: token, kitchenURL: ks.URL, aiURL: as.URL, publicURL: "ws://live.test", ticketTTL: time.Minute, frameInterval: 500 * time.Millisecond, aiTimeout: 5 * time.Second}
	s := httptest.NewServer(newServer(cfg, newMemoryTickets()).routes())
	t.Cleanup(s.Close)
	return &rig{t, k, a, s}
}

func (r *rig) ticket() string {
	req, _ := http.NewRequest(http.MethodPost, r.srv.URL+"/v1/live/tickets", strings.NewReader(`{"session_id":"`+session+`"}`))
	req.Header.Set("X-Internal-Token", token)
	req.Header.Set("X-Account-Id", account)
	req.Header.Set("Accept-Language", "en")
	res, err := http.DefaultClient.Do(req)
	if err != nil || res.StatusCode != 201 {
		r.t.Fatalf("ticket: %v %v", err, res)
	}
	var body map[string]any
	_ = json.NewDecoder(res.Body).Decode(&body)
	if body["ws_url"] != "ws://live.test/v1/live/ws" || body["expires_in"].(float64) != 60 {
		r.t.Fatalf("ticket body %v", body)
	}
	return body["ticket"].(string)
}

type wsClient struct {
	t    *testing.T
	conn *websocket.Conn
}

func (r *rig) dial(ticket string) (*wsClient, *http.Response, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, res, err := websocket.Dial(ctx, strings.Replace(r.srv.URL, "http", "ws", 1)+"/v1/live/ws?ticket="+ticket, nil)
	if err != nil {
		return nil, res, err
	}
	conn.SetReadLimit(maxMessageBytes)
	c := &wsClient{r.t, conn}
	r.t.Cleanup(func() { conn.Close(websocket.StatusNormalClosure, "") })
	return c, res, nil
}

func (c *wsClient) send(m map[string]any) {
	raw, _ := json.Marshal(m)
	if err := c.conn.Write(context.Background(), websocket.MessageText, raw); err != nil {
		c.t.Fatal(err)
	}
}

func (c *wsClient) next() map[string]any {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, raw, err := c.conn.Read(ctx)
	if err != nil {
		c.t.Fatalf("read: %v", err)
	}
	var m map[string]any
	_ = json.Unmarshal(raw, &m)
	return m
}

func (c *wsClient) expect(typ string) map[string]any {
	c.t.Helper()
	m := c.next()
	if m["type"] != typ {
		c.t.Fatalf("want %s, got %v", typ, m)
	}
	return m
}

func TestTicketRules(t *testing.T) {
	r := newRig(t)
	post := func(headers map[string]string, body string) int {
		req, _ := http.NewRequest(http.MethodPost, r.srv.URL+"/v1/live/tickets", strings.NewReader(body))
		for k, v := range headers {
			req.Header.Set(k, v)
		}
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		return res.StatusCode
	}
	ok := map[string]string{"X-Internal-Token": token, "X-Account-Id": account}
	if s := post(map[string]string{"X-Account-Id": account}, `{"session_id":"`+session+`"}`); s != 401 {
		t.Fatalf("no internal token: %d", s)
	}
	if s := post(ok, `{"session_id":"nope"}`); s != 400 {
		t.Fatalf("bad id: %d", s)
	}
	if s := post(map[string]string{"X-Internal-Token": token, "X-Account-Id": "0193a8f0-0000-7000-8000-00000000ffff"}, `{"session_id":"`+session+`"}`); s != 404 {
		t.Fatalf("someone else's session: %d", s)
	}
	tk := r.ticket()
	if _, _, err := r.dial(tk); err != nil {
		t.Fatal(err)
	}
	if _, res, err := r.dial(tk); err == nil || res.StatusCode != 401 {
		t.Fatalf("a ticket opens one stream only: %v", err)
	}
	if _, res, err := r.dial("forged"); err == nil || res.StatusCode != 401 {
		t.Fatalf("forged ticket: %v", err)
	}
}

func TestSpokenNextIsAppliedOnceAndReachesOtherDevices(t *testing.T) {
	r := newRig(t)
	phone, _, _ := r.dial(r.ticket())
	tablet, _, _ := r.dial(r.ticket())
	if s := phone.expect("snapshot")["session"].(map[string]any); s["version"].(float64) != 1 {
		t.Fatalf("snapshot %v", s)
	}
	tablet.expect("snapshot")

	phone.send(map[string]any{"type": "utterance", "request_id": "req-0001", "text": "done, next"})
	m := phone.expect("suggestion")
	if m["applied"] != true || m["session"].(map[string]any)["current_step"].(float64) != 2 {
		t.Fatalf("suggestion %v", m)
	}
	if s := tablet.expect("snapshot")["session"].(map[string]any); s["current_step"].(float64) != 2 {
		t.Fatalf("other device %v", s)
	}
	r.kitchen.mu.Lock()
	a := r.kitchen.actions[0]
	r.kitchen.mu.Unlock()
	if a["source"] != "assistant" || a["step"].(float64) != 2 || a["base_version"].(float64) != 1 {
		t.Fatalf("kitchen action %v", a)
	}
	r.ai.mu.Lock()
	call := r.ai.calls[0]
	r.ai.mu.Unlock()
	if call["session_id"] != session || call["account_id"] != account || call["lang"] != "en" || call["recipe"].(map[string]any)["steps"].([]any)[0].(map[string]any)["text"] != "Piyoz. Toʻgʻrang" {
		t.Fatalf("ai call %v", call)
	}

	// A question gets an answer and changes nothing.
	phone.send(map[string]any{"type": "utterance", "request_id": "req-0002", "text": "how small?"})
	if m := phone.expect("suggestion"); m["applied"] != false || m["suggestion"].(map[string]any)["action"] != "answer" {
		t.Fatalf("answer %v", m)
	}
}

func TestInterruptionDropsTheLateAnswer(t *testing.T) {
	r := newRig(t)
	c, _, _ := r.dial(r.ticket())
	c.expect("snapshot")
	r.ai.mu.Lock()
	r.ai.hold = make(chan struct{})
	r.ai.mu.Unlock()
	c.send(map[string]any{"type": "utterance", "request_id": "req-slow-1", "text": "done, next"})
	time.Sleep(100 * time.Millisecond)
	c.send(map[string]any{"type": "interrupt"})
	if m := c.expect("cancelled"); m["request_id"] != "req-slow-1" {
		t.Fatalf("cancelled %v", m)
	}
	r.ai.mu.Lock()
	close(r.ai.hold)
	r.ai.hold = nil
	r.ai.mu.Unlock()
	c.send(map[string]any{"type": "ping"})
	c.expect("pong") // nothing about req-slow-1 arrives before this
	r.kitchen.mu.Lock()
	n := len(r.kitchen.actions)
	r.kitchen.mu.Unlock()
	if n != 0 {
		t.Fatalf("an interrupted answer must not change the step, got %d actions", n)
	}
}

func TestFramesNeedConfirmationAndAreRateLimited(t *testing.T) {
	r := newRig(t)
	c, _, _ := r.dial(r.ticket())
	c.expect("snapshot")
	c.send(map[string]any{"type": "frame", "request_id": "frame-001", "image_base64": "aGVsbG8gd29ybGQgaGVsbG8="})
	c.send(map[string]any{"type": "frame", "request_id": "frame-002", "image_base64": "aGVsbG8gd29ybGQgaGVsbG8="})
	got := map[string]map[string]any{}
	for i := 0; i < 2; i++ {
		m := c.next()
		got[m["type"].(string)] = m
	}
	if got["dropped"]["request_id"] != "frame-002" {
		t.Fatalf("second frame should be dropped: %v", got)
	}
	if s := got["suggestion"]; s["requires_confirmation"] != true || s["applied"] != false {
		t.Fatalf("a frame never moves the step by itself: %v", s)
	}
	// The cook confirms with a tap; a stale tap from another device gets the confirmed state.
	c.send(map[string]any{"type": "action", "action_id": "0193a8f0-0000-7000-8000-0000000000b1", "base_version": 1, "action": map[string]any{"type": "advance"}})
	if m := c.expect("action_result"); m["applied"] != true {
		t.Fatalf("tap %v", m)
	}
	c.send(map[string]any{"type": "action", "action_id": "0193a8f0-0000-7000-8000-0000000000b2", "base_version": 1, "action": map[string]any{"type": "advance"}})
	if m := c.expect("conflict"); m["session"].(map[string]any)["version"].(float64) != 2 {
		t.Fatalf("conflict %v", m)
	}
}

func TestQuotaGivesManualMode(t *testing.T) {
	r := newRig(t)
	r.ai.quota = true
	c, _, _ := r.dial(r.ticket())
	c.expect("snapshot")
	c.send(map[string]any{"type": "utterance", "request_id": "req-q-001", "text": "next"})
	m := c.expect("degraded")
	if m["reason"] != "quota_exceeded" || m["allowed_mode"] != "manual" || !strings.Contains(m["message"].(string), "limit") {
		t.Fatalf("degraded %v", m)
	}
}

func TestDerivedIDIsStableAndUUIDShaped(t *testing.T) {
	a, b := derivedID("live", session, "req-1"), derivedID("live", session, "req-1")
	if a != b || !uuidRe.MatchString(a) || a == derivedID("live", session, "req-2") {
		t.Fatalf("%s %s", a, b)
	}
}
