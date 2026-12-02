package main

// One WebSocket per device. Messages are JSON text frames.
//
// From the app:
//   {"type":"utterance","request_id":"..","text":".."}     what the cook said or typed
//   {"type":"frame","request_id":"..","image_base64":".."} a camera frame (at most one in flight, rate limited)
//   {"type":"interrupt"} or {"type":"cancel","request_id":".."}  stop the current answer; a late answer is dropped
//   {"type":"action","action_id":"..","base_version":n,"action":{"type":"advance",..}}  a tap, applied by Kitchen
//   {"type":"resync"} / {"type":"ping"}
// To the app:
//   snapshot, suggestion, cancelled, dropped, degraded, action_result, conflict, error, pong

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
)

const (
	maxMessageBytes = 3 << 20 // a 2 MB photo in base64 plus the envelope
	outQueue        = 64
	pingEvery       = 25 * time.Second
)

// hub knows the open connections per session, so a change made from one device reaches the others.
type hub struct {
	mu    sync.Mutex
	conns map[string]map[*client]struct{}
}

func newHub() *hub { return &hub{conns: map[string]map[*client]struct{}{}} }

func (h *hub) add(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.conns[c.session] == nil {
		h.conns[c.session] = map[*client]struct{}{}
	}
	h.conns[c.session][c] = struct{}{}
}

func (h *hub) remove(c *client) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.conns[c.session], c)
	if len(h.conns[c.session]) == 0 {
		delete(h.conns, c.session)
	}
}

// broadcast sends the confirmed state to every other device on the session.
func (h *hub) broadcast(from *client, session map[string]any) {
	h.mu.Lock()
	others := make([]*client, 0)
	for c := range h.conns[from.session] {
		if c != from {
			others = append(others, c)
		}
	}
	h.mu.Unlock()
	for _, c := range others {
		c.send(map[string]any{"type": "snapshot", "session": session})
	}
}

func (h *hub) closeAll() {
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, set := range h.conns {
		for c := range set {
			c.conn.Close(websocket.StatusGoingAway, "server restarting")
		}
	}
}

type request struct {
	id     string
	kind   string // utterance or frame
	cancel context.CancelFunc
}

type client struct {
	s         *server
	conn      *websocket.Conn
	account   string
	session   string
	lang      string
	out       chan any
	ctx       context.Context
	mu        sync.Mutex
	inflight  *request
	lastFrame time.Time
}

// stream: GET /v1/live/ws?ticket=..&lang=.. The ticket is taken (single use) before the upgrade.
func (s *server) stream(w http.ResponseWriter, r *http.Request) {
	t, ok, err := s.tickets.take(r.Context(), r.URL.Query().Get("ticket"))
	if err != nil {
		s.fail(w, r, "SERVICE_UNAVAILABLE", nil)
		return
	}
	if !ok {
		s.fail(w, r, "TICKET_INVALID", nil)
		return
	}
	lang := t.Lang
	if l := r.URL.Query().Get("lang"); validLang(l) {
		lang = l
	}
	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{OriginPatterns: s.cfg.allowedOrigins})
	if err != nil {
		return // Accept has answered the request
	}
	conn.SetReadLimit(maxMessageBytes)
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	c := &client{s: s, conn: conn, account: t.AccountID, session: t.SessionID, lang: lang, out: make(chan any, outQueue), ctx: ctx}
	go c.writeLoop(cancel)
	snap, err := s.kitchen.session(ctx, c.account, c.session, c.lang)
	if err != nil || snap.Status != 200 {
		conn.Close(4404, "session unavailable")
		return
	}
	s.hub.add(c)
	defer s.hub.remove(c)
	c.send(map[string]any{"type": "snapshot", "session": snap.Body})
	c.readLoop()
	c.cancelInflight()
}

// send queues a message; a device that cannot keep up is disconnected rather than slowing the others.
func (c *client) send(msg any) {
	select {
	case c.out <- msg:
	default:
		c.conn.Close(websocket.StatusPolicyViolation, "too slow")
	}
}

func (c *client) writeLoop(cancel context.CancelFunc) {
	ticker := time.NewTicker(pingEvery)
	defer ticker.Stop()
	defer cancel()
	for {
		select {
		case <-c.ctx.Done():
			return
		case msg := <-c.out:
			raw, _ := json.Marshal(msg)
			wctx, done := context.WithTimeout(c.ctx, 10*time.Second)
			err := c.conn.Write(wctx, websocket.MessageText, raw)
			done()
			if err != nil {
				return
			}
		case <-ticker.C:
			pctx, done := context.WithTimeout(c.ctx, 10*time.Second)
			err := c.conn.Ping(pctx)
			done()
			if err != nil {
				return
			}
		}
	}
}

type inbound struct {
	Type        string         `json:"type"`
	RequestID   string         `json:"request_id"`
	Text        string         `json:"text"`
	ImageBase64 string         `json:"image_base64"`
	ActionID    string         `json:"action_id"`
	BaseVersion *int           `json:"base_version"`
	Action      map[string]any `json:"action"`
}

func (c *client) readLoop() {
	for {
		typ, raw, err := c.conn.Read(c.ctx)
		if err != nil {
			return
		}
		if typ != websocket.MessageText {
			c.sendError("", "VALIDATION_ERROR", map[string]any{"field": "type", "reason": "text frames only"})
			continue
		}
		var m inbound
		if err := json.Unmarshal(raw, &m); err != nil {
			c.sendError("", "VALIDATION_ERROR", map[string]any{"field": "body"})
			continue
		}
		c.handle(m)
	}
}

func (c *client) handle(m inbound) {
	switch m.Type {
	case "ping":
		c.send(map[string]any{"type": "pong"})
	case "resync":
		c.sendSnapshot()
	case "interrupt", "cancel":
		c.cancelInflight()
	case "utterance":
		if !requestIDRe.MatchString(m.RequestID) {
			c.sendError(m.RequestID, "VALIDATION_ERROR", map[string]any{"field": "request_id"})
			return
		}
		text := strings.TrimSpace(m.Text)
		if l := len([]rune(text)); l < 1 || l > 1000 {
			c.sendError(m.RequestID, "VALIDATION_ERROR", map[string]any{"field": "text"})
			return
		}
		// Speaking again interrupts the previous answer (FR-COOK-03).
		c.cancelInflight()
		c.start(m.RequestID, "utterance", map[string]any{"type": "utterance", "text": text})
	case "frame":
		if !requestIDRe.MatchString(m.RequestID) {
			c.sendError(m.RequestID, "VALIDATION_ERROR", map[string]any{"field": "request_id"})
			return
		}
		if m.ImageBase64 == "" {
			c.sendError(m.RequestID, "VALIDATION_ERROR", map[string]any{"field": "image_base64"})
			return
		}
		c.mu.Lock()
		busy := c.inflight != nil
		tooSoon := time.Since(c.lastFrame) < c.s.cfg.frameInterval
		if !busy && !tooSoon {
			c.lastFrame = time.Now()
		}
		c.mu.Unlock()
		// Frames never interrupt an answer and are dropped under load rather than queued.
		if busy || tooSoon {
			reason := "busy"
			if !busy {
				reason = "rate"
			}
			c.send(map[string]any{"type": "dropped", "request_id": m.RequestID, "reason": reason})
			return
		}
		c.start(m.RequestID, "frame", map[string]any{"type": "frame", "image_base64": m.ImageBase64})
	case "action":
		c.forwardAction(m)
	default:
		c.sendError(m.RequestID, "VALIDATION_ERROR", map[string]any{"field": "type"})
	}
}

func (c *client) cancelInflight() {
	c.mu.Lock()
	r := c.inflight
	c.inflight = nil
	c.mu.Unlock()
	if r != nil {
		r.cancel()
		c.send(map[string]any{"type": "cancelled", "request_id": r.id})
	}
}

func (c *client) start(id, kind string, observation map[string]any) {
	ctx, cancel := context.WithTimeout(c.ctx, c.s.cfg.aiTimeout)
	r := &request{id: id, kind: kind, cancel: cancel}
	c.mu.Lock()
	c.inflight = r
	c.mu.Unlock()
	go func() {
		defer cancel()
		msg := c.ask(ctx, r, observation)
		// Only the request that is still current may speak: an interrupted one says nothing more.
		c.mu.Lock()
		current := c.inflight == r
		if current {
			c.inflight = nil
		}
		c.mu.Unlock()
		if current && msg != nil {
			c.send(msg)
		}
	}()
}

// ask runs one assistant turn: fresh confirmed state from Kitchen, AI Core, then (for a spoken
// "next" that passed the safety gate) the step change applied by Kitchen against that same version.
func (c *client) ask(ctx context.Context, r *request, observation map[string]any) map[string]any {
	snap, err := c.s.kitchen.session(ctx, c.account, c.session, c.lang)
	if ctx.Err() != nil {
		return nil
	}
	if err != nil || snap.Status != 200 {
		return c.errorMsg(r.id, "SERVICE_UNAVAILABLE", nil)
	}
	if st, _ := snap.Body["status"].(string); st != "active" {
		return c.errorMsg(r.id, "SESSION_CLOSED", map[string]any{"status": st})
	}
	version, _ := snap.Body["version"].(float64)
	current, _ := snap.Body["current_step"].(float64)
	steps := []map[string]any{}
	if list, ok := snap.Body["steps"].([]any); ok {
		for _, raw := range list {
			s, _ := raw.(map[string]any)
			title, _ := s["title"].(string)
			body, _ := s["body"].(string)
			steps = append(steps, map[string]any{"index": s["position"], "text": strings.TrimSpace(title + ". " + body)})
		}
	}
	allergens := []any{}
	recipe := map[string]any{"current_step": int(current)}
	if rec, ok := snap.Body["recipe"].(map[string]any); ok {
		if a, ok := rec["allergens"].([]any); ok {
			allergens = a
		}
		if name, ok := rec["name"].(string); ok {
			recipe["name"] = name
		}
		// Ground the answer in our own recipe card: ingredients with amounts. Optional, so a slow or
		// failed lookup never blocks the turn.
		if slug, ok := rec["slug"].(string); ok && slug != "" {
			if card, err := c.s.kitchen.recipe(ctx, slug, c.lang); err == nil && card.Status == 200 {
				recipe["servings"] = card.Body["servings"]
				recipe["ingredients"] = ingredientLines(card.Body["ingredients"])
			}
		}
	}
	recipe["steps"], recipe["allergens"] = steps, allergens
	res, err := c.s.ai.nextStep(ctx, c.lang, map[string]any{
		"call_id": derivedID("live", c.session, r.id), "account_id": c.account, "session_id": c.session, "lang": c.lang,
		"recipe":      recipe,
		"observation": observation,
	})
	if ctx.Err() != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			return c.degraded(r.id, "ai_timeout", nil)
		}
		return nil
	}
	if err != nil || res.Status >= 500 {
		return c.degraded(r.id, "ai_unavailable", nil)
	}
	if res.Status == 429 && res.errorCode() == "QUOTA_EXCEEDED" {
		return c.degraded(r.id, "quota_exceeded", res.errorDetails())
	}
	if res.Status != 200 {
		c.s.log.Error("ai refused", "status", res.Status, "code", res.errorCode(), "session", c.session)
		return c.degraded(r.id, "ai_unavailable", nil)
	}
	status, _ := res.Body["status"].(string)
	msg := map[string]any{"type": "suggestion", "request_id": r.id, "status": status, "observation": res.Body["observation"],
		"suggestion": res.Body["suggestion"], "reason": res.Body["reason"], "applied": false, "requires_confirmation": false,
		"source": res.Body["source"]}
	if status == "degraded" {
		return c.degraded(r.id, "ai_unavailable", nil)
	}
	sug, _ := res.Body["suggestion"].(map[string]any)
	if status != "ok" || sug == nil || sug["action"] != "advance" {
		return msg
	}
	if r.kind == "frame" {
		// What the camera sees never moves the step by itself (FR-COOK-02); the cook confirms.
		msg["requires_confirmation"] = true
		return msg
	}
	applied, err := c.s.kitchen.act(ctx, c.account, c.session, c.lang, map[string]any{
		"action_id": derivedID("live-apply", c.session, r.id), "base_version": int(version), "type": "advance", "source": "assistant", "step": sug["step_index"],
	})
	if ctx.Err() != nil {
		return nil
	}
	switch {
	case err != nil || applied.Status >= 500:
		msg["requires_confirmation"] = true
	case applied.Status == 200:
		session, _ := applied.Body["session"].(map[string]any)
		msg["applied"] = true
		msg["session"] = session
		c.s.hub.broadcast(c, session)
	case applied.Status == 409:
		// The state moved while the assistant was thinking: the answer is stale, show the confirmed state.
		msg["reason"] = "state_changed"
		if d := applied.errorDetails(); d != nil {
			msg["session"] = d["session"]
		}
	default:
		msg["requires_confirmation"] = true
	}
	return msg
}

func (c *client) forwardAction(m inbound) {
	if !uuidRe.MatchString(m.ActionID) || m.BaseVersion == nil || m.Action == nil {
		c.sendError("", "VALIDATION_ERROR", map[string]any{"field": "action"})
		return
	}
	body := map[string]any{}
	for k, v := range m.Action {
		body[k] = v
	}
	body["action_id"], body["base_version"], body["source"] = m.ActionID, *m.BaseVersion, "user"
	go func() {
		ctx, cancel := context.WithTimeout(c.ctx, 10*time.Second)
		defer cancel()
		res, err := c.s.kitchen.act(ctx, c.account, c.session, c.lang, body)
		switch {
		case err != nil || res.Status >= 500:
			c.send(map[string]any{"type": "error", "action_id": m.ActionID, "code": "SERVICE_UNAVAILABLE", "message": errorTable["SERVICE_UNAVAILABLE"].message[c.lang], "retryable": true})
		case res.Status == 200:
			session, _ := res.Body["session"].(map[string]any)
			c.send(map[string]any{"type": "action_result", "action_id": m.ActionID, "applied": res.Body["applied"], "session": session})
			if res.Body["applied"] == true {
				c.s.hub.broadcast(c, session)
			}
		case res.errorCode() == "VERSION_CONFLICT":
			d := res.errorDetails()
			c.send(map[string]any{"type": "conflict", "action_id": m.ActionID, "session": d["session"]})
		default:
			code := res.errorCode()
			if _, ok := errorTable[code]; !ok {
				code = "VALIDATION_ERROR"
			}
			c.send(map[string]any{"type": "error", "action_id": m.ActionID, "code": code, "message": errorTable[code].message[c.lang], "details": res.errorDetails(), "retryable": false})
		}
	}()
}

func (c *client) sendSnapshot() {
	go func() {
		ctx, cancel := context.WithTimeout(c.ctx, 10*time.Second)
		defer cancel()
		snap, err := c.s.kitchen.session(ctx, c.account, c.session, c.lang)
		if err != nil || snap.Status != 200 {
			c.sendError("", "SERVICE_UNAVAILABLE", nil)
			return
		}
		c.send(map[string]any{"type": "snapshot", "session": snap.Body})
	}()
}

func (c *client) degraded(id, reason string, details map[string]any) map[string]any {
	code := "AI_UNAVAILABLE"
	if reason == "quota_exceeded" {
		code = "QUOTA_EXCEEDED"
	}
	return map[string]any{"type": "degraded", "request_id": id, "reason": reason, "allowed_mode": "manual", "message": errorTable[code].message[c.lang], "details": details}
}

func (c *client) errorMsg(id, code string, details map[string]any) map[string]any {
	e := errorTable[code]
	return map[string]any{"type": "error", "request_id": id, "code": code, "message": e.message[c.lang], "details": details, "retryable": e.retryable}
}

func (c *client) sendError(id, code string, details map[string]any) {
	c.send(c.errorMsg(id, code, details))
}

// ingredientLines turns the recipe card's ingredients into "Rice — 500 g" lines for the prompt.
func ingredientLines(raw any) []string {
	list, _ := raw.([]any)
	out := make([]string, 0, len(list))
	for _, item := range list {
		ing, _ := item.(map[string]any)
		name, _ := ing["name"].(string)
		if name == "" {
			continue
		}
		line := name
		if q, ok := ing["quantity"].(float64); ok && q > 0 {
			unit, _ := ing["unit_label"].(string)
			line = strings.TrimSpace(fmt.Sprintf("%s — %s %s", name, strconv.FormatFloat(q, 'f', -1, 64), unit))
		}
		out = append(out, line)
	}
	return out
}
