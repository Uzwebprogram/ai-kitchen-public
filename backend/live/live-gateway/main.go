// Live Gateway: the streaming entry point for live cooking. It issues single-use stream tickets
// (asked through the API gateway with a verified customer), holds one WebSocket per device, sends
// utterances and frames to AI Core, drops late answers after an interruption, and asks Kitchen to
// apply only confirmed steps. Kitchen stays the owner of the session state.
package main

import (
	"context"
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/redis/go-redis/v9"
)

var (
	uuidRe      = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	requestIDRe = regexp.MustCompile(`^[A-Za-z0-9._-]{8,64}$`)
)

type config struct {
	port           string
	internalToken  string
	kitchenURL     string
	aiURL          string
	publicURL      string // what the app dials, e.g. ws://localhost:8100
	redisURL       string
	ticketTTL      time.Duration
	frameInterval  time.Duration
	aiTimeout      time.Duration
	allowedOrigins []string
}

func env(name, fallback string) string {
	if v := os.Getenv(name); v != "" {
		return v
	}
	return fallback
}

func loadConfig() (config, error) {
	c := config{
		port:          env("PORT", "8100"),
		internalToken: os.Getenv("INTERNAL_TOKEN"),
		kitchenURL:    strings.TrimRight(os.Getenv("KITCHEN_URL"), "/"),
		aiURL:         strings.TrimRight(os.Getenv("AI_URL"), "/"),
		publicURL:     strings.TrimRight(env("LIVE_PUBLIC_URL", "ws://localhost:8100"), "/"),
		redisURL:      os.Getenv("REDIS_URL"),
	}
	if len(c.internalToken) < 32 {
		return c, errors.New("INTERNAL_TOKEN must be at least 32 characters")
	}
	if c.kitchenURL == "" || c.aiURL == "" {
		return c, errors.New("KITCHEN_URL and AI_URL are required")
	}
	var err error
	if c.ticketTTL, err = seconds("LIVE_TICKET_TTL_SECONDS", 60); err != nil {
		return c, err
	}
	if c.aiTimeout, err = seconds("AI_TIMEOUT_SECONDS", 15); err != nil {
		return c, err
	}
	ms, err := strconv.Atoi(env("LIVE_FRAME_INTERVAL_MS", "1000"))
	if err != nil || ms < 0 {
		return c, errors.New("invalid LIVE_FRAME_INTERVAL_MS")
	}
	c.frameInterval = time.Duration(ms) * time.Millisecond
	for _, o := range strings.Split(os.Getenv("LIVE_ALLOWED_ORIGINS"), ",") {
		if o = strings.TrimSpace(o); o != "" {
			c.allowedOrigins = append(c.allowedOrigins, o)
		}
	}
	return c, nil
}

func seconds(name string, fallback int) (time.Duration, error) {
	n, err := strconv.Atoi(env(name, strconv.Itoa(fallback)))
	if err != nil || n < 1 {
		return 0, fmt.Errorf("invalid %s", name)
	}
	return time.Duration(n) * time.Second, nil
}

type server struct {
	cfg     config
	kitchen kitchen
	ai      aiCore
	tickets ticketStore
	hub     *hub
	log     *slog.Logger
}

func newServer(cfg config, tickets ticketStore) *server {
	return &server{
		cfg:     cfg,
		kitchen: kitchen{upstream{cfg.kitchenURL, cfg.internalToken, newHTTPClient(10 * time.Second)}},
		ai:      aiCore{upstream{cfg.aiURL, cfg.internalToken, newHTTPClient(cfg.aiTimeout + time.Second)}},
		tickets: tickets,
		hub:     newHub(),
		log:     slog.New(slog.NewJSONHandler(os.Stdout, nil)),
	}
}

func (s *server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) { writeJSON(w, 200, map[string]string{"status": "ok"}) })
	mux.HandleFunc("GET /readyz", func(w http.ResponseWriter, r *http.Request) {
		if err := s.tickets.ping(r.Context()); err != nil {
			s.fail(w, r, "SERVICE_UNAVAILABLE", nil)
			return
		}
		writeJSON(w, 200, map[string]string{"status": "ok"})
	})
	mux.HandleFunc("POST /v1/live/tickets", s.issueTicket)
	mux.HandleFunc("GET /v1/live/ws", s.stream)
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) { s.fail(w, r, "NOT_FOUND", nil) })
	return s.withRequestID(mux)
}

type ctxKey string

func (s *server) withRequestID(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := r.Header.Get("X-Request-Id")
		if !requestIDRe.MatchString(id) {
			b := make([]byte, 16)
			_, _ = rand.Read(b)
			id = hex.EncodeToString(b)
		}
		w.Header().Set("X-Request-Id", id)
		w.Header().Set("Cache-Control", "no-store")
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), ctxKey("request_id"), id)))
	})
}

// issueTicket: POST /v1/live/tickets {session_id}. Reached only through the API gateway, which passes
// the verified account as X-Account-Id with the internal token. Kitchen confirms the session is theirs.
func (s *server) issueTicket(w http.ResponseWriter, r *http.Request) {
	given := r.Header.Get("X-Internal-Token")
	if subtle.ConstantTimeCompare([]byte(given), []byte(s.cfg.internalToken)) != 1 {
		s.fail(w, r, "AUTH_REQUIRED", nil)
		return
	}
	account := r.Header.Get("X-Account-Id")
	if !uuidRe.MatchString(account) {
		s.fail(w, r, "AUTH_REQUIRED", nil)
		return
	}
	var body struct {
		SessionID string `json:"session_id"`
	}
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&body); err != nil || !uuidRe.MatchString(body.SessionID) {
		s.fail(w, r, "VALIDATION_ERROR", map[string]any{"field": "session_id"})
		return
	}
	lang := negotiate(r.Header.Get("Accept-Language"))
	snap, err := s.kitchen.session(r.Context(), account, body.SessionID, lang)
	if err != nil || snap.Status >= 500 {
		s.fail(w, r, "SERVICE_UNAVAILABLE", nil)
		return
	}
	if snap.Status == 404 {
		s.fail(w, r, "NOT_FOUND", nil)
		return
	}
	if snap.Status != 200 {
		s.fail(w, r, "SERVICE_UNAVAILABLE", nil)
		return
	}
	if st, _ := snap.Body["status"].(string); st == "completed" || st == "abandoned" {
		s.fail(w, r, "SESSION_CLOSED", map[string]any{"status": st})
		return
	}
	key := newTicketKey()
	if err := s.tickets.put(r.Context(), key, ticket{account, body.SessionID, lang}, s.cfg.ticketTTL); err != nil {
		s.fail(w, r, "SERVICE_UNAVAILABLE", nil)
		return
	}
	writeJSON(w, 201, map[string]any{"ticket": key, "expires_in": int(s.cfg.ticketTTL.Seconds()), "ws_url": s.cfg.publicURL + "/v1/live/ws"})
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

func (s *server) fail(w http.ResponseWriter, r *http.Request, code string, details map[string]any) {
	lang := negotiate(r.Header.Get("Accept-Language"))
	e := errorTable[code]
	if details == nil {
		details = map[string]any{}
	}
	id, _ := r.Context().Value(ctxKey("request_id")).(string)
	w.Header().Set("Content-Language", lang)
	writeJSON(w, e.status, map[string]any{"error": map[string]any{"code": code, "message": e.message[lang], "details": details, "request_id": id, "retryable": e.retryable}})
}

func main() {
	cfg, err := loadConfig()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	var tickets ticketStore = newMemoryTickets()
	if cfg.redisURL != "" {
		opts, err := redis.ParseURL(cfg.redisURL)
		if err != nil {
			fmt.Fprintln(os.Stderr, "invalid REDIS_URL")
			os.Exit(1)
		}
		tickets = redisTickets{redis.NewClient(opts)}
	}
	s := newServer(cfg, tickets)
	srv := &http.Server{Addr: ":" + cfg.port, Handler: s.routes(), ReadHeaderTimeout: 10 * time.Second}
	go func() {
		s.log.Info("live gateway listening", "port", cfg.port)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			s.log.Error("listen", "error", err.Error())
			os.Exit(1)
		}
	}()
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
	<-stop
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	s.hub.closeAll()
	_ = srv.Shutdown(ctx)
}
