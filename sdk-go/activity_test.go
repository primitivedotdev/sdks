package primitive

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v3/api"
)

func TestValidateActivityHeaders(t *testing.T) {
	gotReason, err := ValidateActivityReason("  Check  invoices\t")
	if err != nil || gotReason != "Check invoices" {
		t.Fatalf("unexpected ValidateActivityReason result: %q, %v", gotReason, err)
	}
	gotRunID, err := ValidateActivityRunID("  run_2026-12-04:1  ")
	if err != nil || gotRunID != "run_2026-12-04:1" {
		t.Fatalf("unexpected ValidateActivityRunID result: %q, %v", gotRunID, err)
	}
	for _, bad := range []string{"", "   ", "bad\r\nheader", "bad \u2019 unicode", "\ufeffbom", "\x1fctrl"} {
		if _, err := ValidateActivityReason(bad); err == nil {
			t.Fatalf("expected error for invalid reason %q", bad)
		}
	}
	for _, bad := range []string{"", "has space", "bad\nid", "run_1\n"} {
		if _, err := ValidateActivityRunID(bad); err == nil {
			t.Fatalf("expected error for invalid runID %q", bad)
		}
	}
}

func TestGoActivityResourceAndHeaders(t *testing.T) {
	threadID := uuid.MustParse("11111111-1111-4111-8111-111111111111")
	emailID := uuid.MustParse("22222222-2222-4222-8222-222222222222")
	activityID := uuid.MustParse("33333333-3333-4333-8333-333333333333")

	sampleActor := map[string]any{
		"kind":                "org_key",
		"id":                  "44444444-4444-4444-8444-444444444444",
		"label":               "Invoice Bot",
		"ownership":           "personal_agent",
		"owner_user_id":       "55555555-5555-4555-8555-555555555555",
		"owner_label":         "Ashley",
		"agent_connection_id": nil,
		"oauth_client_id":     nil,
	}
	sampleActivity := map[string]any{
		"id":              activityID.String(),
		"source":          "agent",
		"thread_id":       threadID.String(),
		"email_id":        emailID.String(),
		"sent_email_id":   nil,
		"actor":           sampleActor,
		"kind":            "action",
		"action":          "brex.upload_invoice",
		"status":          "succeeded",
		"summary":         "Uploaded invoice to Brex",
		"detail":          nil,
		"external_ref":    map[string]any{"system": "brex", "id": "inv_42"},
		"data":            map[string]any{"amount_cents": 42000},
		"run_id":          "run_1",
		"trace_url":       nil,
		"idempotency_key": "inv_42:v1",
		"visibility":      "thread",
		"revision":        1,
		"status_history":  []any{},
		"started_at":      "2026-12-04T19:00:00Z",
		"completed_at":    "2026-12-04T19:00:01Z",
		"updated_by":      nil,
		"created_at":      "2026-12-04T19:00:00Z",
		"updated_at":      "2026-12-04T19:00:01Z",
		"occurred_at":     "2026-12-04T19:00:00Z",
	}

	type seenReq struct {
		method         string
		path           string
		reason         string
		runID          string
		idempotencyKey string
	}
	var mu sync.Mutex
	var seen []seenReq

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		seen = append(seen, seenReq{
			method:         r.Method,
			path:           r.URL.Path,
			reason:         r.Header.Get(PrimitiveReasonHeader),
			runID:          r.Header.Get(PrimitiveRunIDHeader),
			idempotencyKey: r.Header.Get("Idempotency-Key"),
		})
		mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch {
		case r.Method == http.MethodPost && r.URL.Path == "/v1/threads/"+threadID.String()+"/activities":
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data":    map[string]any{"activity": sampleActivity, "updated": false},
			})
		case r.Method == http.MethodPost && r.URL.Path == "/v1/emails/"+emailID.String()+"/activities":
			w.WriteHeader(http.StatusCreated)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data":    map[string]any{"activity": sampleActivity, "updated": false},
			})
		case r.Method == http.MethodPatch && r.URL.Path == "/v1/threads/"+threadID.String()+"/activities/"+activityID.String():
			updated := map[string]any{}
			for k, v := range sampleActivity {
				updated[k] = v
			}
			updated["status"] = "needs_review"
			updated["revision"] = 2
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data":    map[string]any{"activity": updated},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/v1/threads/"+threadID.String()+"/timeline":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"thread_id":   threadID.String(),
					"items":       []any{sampleActivity},
					"next_cursor": nil,
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/v1/activity/mail":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"items":       []any{sampleActivity},
					"next_cursor": nil,
				},
			})
		case r.Method == http.MethodGet && r.URL.Path == "/v1/activity/mail/actors":
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": true,
				"data": map[string]any{
					"actors": []any{
						map[string]any{
							"actor":             sampleActor,
							"threads_touched":   3,
							"verified_events":   9,
							"work_total":        3,
							"work_succeeded":    2,
							"work_failed":       1,
							"work_needs_review": 0,
							"work_started":      0,
							"work_skipped":      0,
							"recent_actions":    []string{"brex.upload_invoice"},
							"first_active_at":   "2026-12-01T00:00:00Z",
							"last_active_at":    "2026-12-04T19:00:00Z",
						},
					},
				},
			})
		default:
			w.WriteHeader(http.StatusNotFound)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error":   map[string]any{"code": "not_found", "message": "not found"},
			})
		}
	}))
	defer srv.Close()

	client, err := NewClientWithOptions("prim_test_key", ClientOptions{
		APIBaseURL1: srv.URL + "/v1",
		APIBaseURL2: srv.URL + "/v1",
		Reason:      "Default invoice pass",
		RunID:       "run_default_1",
		HTTPClient:  srv.Client(),
	})
	if err != nil {
		t.Fatalf("NewClientWithOptions failed: %v", err)
	}

	ctx := context.Background()
	created, err := client.Activity.LogThread(ctx, threadID, &primitiveapi.CreateThreadActivityInput{
		Action:  primitiveapi.NewOptString("brex.upload_invoice"),
		Status:  primitiveapi.NewOptThreadActivityStatus(primitiveapi.ThreadActivityStatusSucceeded),
		Summary: "Uploaded invoice to Brex",
		ExternalRef: primitiveapi.NewOptNilActivityExternalRef(primitiveapi.ActivityExternalRef{
			System: "brex",
			ID:     primitiveapi.NewOptString("inv_42"),
			URL:    primitiveapi.NewOptString("https://dashboard.brex.com/expenses/inv_42"),
		}),
		TraceURL: primitiveapi.NewOptNilString("https://traces.example.test/runs/1"),
	}, "inv_42:v1")
	if err != nil {
		t.Fatalf("LogThread failed: %v", err)
	}
	if created.Activity.ID != activityID {
		t.Fatalf("unexpected activity id: %s", created.Activity.ID)
	}

	overrideCtx, err := WithActivityContext(ctx, "Per-call override", "run_override_2")
	if err != nil {
		t.Fatalf("WithActivityContext failed: %v", err)
	}
	if _, err := client.Activity.LogEmail(overrideCtx, emailID, &primitiveapi.CreateEmailActivityInput{
		Summary:  "Anchored to email",
		TraceURL: primitiveapi.NewOptNilString("https://traces.example.test/runs/2"),
	}, ""); err != nil {
		t.Fatalf("LogEmail failed: %v", err)
	}

	updated, err := client.Activity.Update(ctx, threadID, activityID, &primitiveapi.UpdateThreadActivityInput{
		Status:   primitiveapi.NewOptThreadActivityStatus(primitiveapi.ThreadActivityStatusNeedsReview),
		TraceURL: primitiveapi.NewOptNilString("https://traces.example.test/runs/3"),
	})
	if err != nil {
		t.Fatalf("Update failed: %v", err)
	}
	if updated.Activity.Revision != 2 {
		t.Fatalf("expected revision 2, got %d", updated.Activity.Revision)
	}

	timeline, err := client.Activity.Timeline(ctx, primitiveapi.GetThreadTimelineParams{ID: threadID})
	if err != nil || len(timeline.Items) != 1 {
		t.Fatalf("Timeline failed: %v, len=%d", err, len(timeline.Items))
	}

	feed, err := client.Activity.List(ctx, primitiveapi.ListOrgMailActivityParams{})
	if err != nil || len(feed.Items) != 1 {
		t.Fatalf("List failed: %v, len=%d", err, len(feed.Items))
	}

	actors, err := client.Activity.Actors(ctx, primitiveapi.ListMailActivityActorsParams{})
	if err != nil || len(actors.Actors) != 1 {
		t.Fatalf("Actors failed: %v, len=%d", err, len(actors.Actors))
	}

	if seen[0].reason != "Default invoice pass" || seen[0].runID != "run_default_1" || seen[0].idempotencyKey != "inv_42:v1" {
		t.Fatalf("unexpected headers on req 0: %+v", seen[0])
	}
	if seen[1].reason != "Per-call override" || seen[1].runID != "run_override_2" {
		t.Fatalf("unexpected headers on req 1: %+v", seen[1])
	}

	if _, err := client.Activity.List(ctx, primitiveapi.ListOrgMailActivityParams{
		Format: primitiveapi.NewOptListOrgMailActivityFormat(primitiveapi.ListOrgMailActivityFormatCsv),
	}); err == nil {
		t.Fatalf("expected error for format=csv on typed Activity.List")
	}

	// Passing primitiveapi.WithClient via Extra must still preserve Reason/RunID and context overrides.
	extraClient, err := NewClientWithOptions("prim_test_key", ClientOptions{
		APIBaseURL1: srv.URL + "/v1",
		APIBaseURL2: srv.URL + "/v1",
		Reason:      "Extra client default",
		RunID:       "run_extra_1",
		Extra:       []primitiveapi.ClientOption{primitiveapi.WithClient(srv.Client())},
	})
	if err != nil {
		t.Fatalf("NewClientWithOptions with Extra WithClient failed: %v", err)
	}
	if _, err := extraClient.Activity.Actors(ctx, primitiveapi.ListMailActivityActorsParams{}); err != nil {
		t.Fatalf("extraClient Actors failed: %v", err)
	}
	last := seen[len(seen)-1]
	if last.reason != "Extra client default" || last.runID != "run_extra_1" {
		t.Fatalf("expected Extra WithClient to preserve activity headers, got %+v", last)
	}

	// WithoutReason / WithoutRunID clear client defaults and parent context values.
	noReasonCtx := WithoutReason(overrideCtx)
	if _, err := client.Activity.Actors(noReasonCtx, primitiveapi.ListMailActivityActorsParams{}); err != nil {
		t.Fatalf("Actors with WithoutReason failed: %v", err)
	}
	last = seen[len(seen)-1]
	if last.reason != "" || last.runID != "run_override_2" {
		t.Fatalf("expected WithoutReason to clear only reason, got %+v", last)
	}

	noHeadersCtx := WithoutRunID(noReasonCtx)
	if _, err := client.Activity.Actors(noHeadersCtx, primitiveapi.ListMailActivityActorsParams{}); err != nil {
		t.Fatalf("Actors with WithoutReason+WithoutRunID failed: %v", err)
	}
	last = seen[len(seen)-1]
	if last.reason != "" || last.runID != "" {
		t.Fatalf("expected WithoutReason+WithoutRunID to clear both headers, got %+v", last)
	}

	// WithReason / WithRunID re-enable headers on a cleared context.
	restoredCtx, err := WithReason(noHeadersCtx, "Restored reason")
	if err != nil {
		t.Fatalf("WithReason on cleared context failed: %v", err)
	}
	restoredCtx, err = WithRunID(restoredCtx, "run_restored_3")
	if err != nil {
		t.Fatalf("WithRunID on cleared context failed: %v", err)
	}
	if _, err := client.Activity.Actors(restoredCtx, primitiveapi.ListMailActivityActorsParams{}); err != nil {
		t.Fatalf("Actors with restored context failed: %v", err)
	}
	last = seen[len(seen)-1]
	if last.reason != "Restored reason" || last.runID != "run_restored_3" {
		t.Fatalf("expected WithReason/WithRunID to re-enable headers, got %+v", last)
	}
}

func TestActivityNilInputGuard(t *testing.T) {
	threadID := uuid.MustParse("11111111-1111-4111-8111-111111111111")
	emailID := uuid.MustParse("22222222-2222-4222-8222-222222222222")
	activityID := uuid.MustParse("33333333-3333-4333-8333-333333333333")

	client, err := NewClientWithOptions("prim_test_key", ClientOptions{
		APIBaseURL1: "http://127.0.0.1:1/v1",
		APIBaseURL2: "http://127.0.0.1:1/v1",
	})
	if err != nil {
		t.Fatalf("NewClientWithOptions failed: %v", err)
	}

	ctx := context.Background()
	if _, err := client.Activity.LogThread(ctx, threadID, nil, ""); err == nil || err.Error() != "input is required" {
		t.Fatalf("expected nil input error from LogThread, got %v", err)
	}
	if _, err := client.Activity.LogEmail(ctx, emailID, nil, ""); err == nil || err.Error() != "input is required" {
		t.Fatalf("expected nil input error from LogEmail, got %v", err)
	}
	if _, err := client.Activity.Update(ctx, threadID, activityID, nil); err == nil || err.Error() != "input is required" {
		t.Fatalf("expected nil input error from Update, got %v", err)
	}
}

func TestActivityErrorResponseDecoding(t *testing.T) {
	threadID := uuid.MustParse("11111111-1111-4111-8111-111111111111")

	var statusToReturn int
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		switch statusToReturn {
		case http.StatusConflict:
			w.WriteHeader(http.StatusConflict)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error": map[string]any{
					"code":    "conflict",
					"message": "An activity with this idempotency_key already exists on this thread.",
					"details": map[string]any{
						"reason": "already_exists",
						"activity": map[string]any{
							"id":       "33333333-3333-4333-8333-333333333333",
							"status":   "started",
							"revision": 2,
						},
					},
				},
			})
		case http.StatusTooManyRequests:
			w.Header().Set("Retry-After", "12")
			w.Header().Set("ratelimit-limit", "60")
			w.Header().Set("ratelimit-remaining", "0")
			w.Header().Set("ratelimit-reset", "12")
			w.WriteHeader(http.StatusTooManyRequests)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error":   map[string]any{"code": "rate_limit_exceeded", "message": "Rate limit exceeded"},
			})
		case http.StatusInternalServerError:
			w.WriteHeader(http.StatusInternalServerError)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error":   map[string]any{"code": "internal_error", "message": "Internal server error"},
			})
		case http.StatusServiceUnavailable:
			w.WriteHeader(http.StatusServiceUnavailable)
			_ = json.NewEncoder(w).Encode(map[string]any{
				"success": false,
				"error":   map[string]any{"code": "service_unavailable", "message": "Service temporarily unavailable"},
			})
		}
	}))
	defer srv.Close()

	client, err := NewClientWithOptions("prim_test_key", ClientOptions{
		APIBaseURL1: srv.URL + "/v1",
		APIBaseURL2: srv.URL + "/v1",
		HTTPClient:  srv.Client(),
	})
	if err != nil {
		t.Fatalf("NewClientWithOptions failed: %v", err)
	}

	ctx := context.Background()

	statusToReturn = http.StatusConflict
	_, err = client.Activity.LogThread(ctx, threadID, &primitiveapi.CreateThreadActivityInput{
		Summary:         "Claim check",
		IdempotencyKey:  primitiveapi.NewOptString("k:1"),
		IfAbsent:        primitiveapi.NewOptBool(true),
		ClaimTTLSeconds: primitiveapi.NewOptInt(300),
	}, "")
	var conflictErr *APIError
	if !errors.As(err, &conflictErr) || conflictErr.StatusCode != http.StatusConflict || conflictErr.Code != "conflict" {
		t.Fatalf("expected 409 conflict APIError, got %T (%v)", err, err)
	}

	statusToReturn = http.StatusTooManyRequests
	_, err = client.Activity.LogThread(ctx, threadID, &primitiveapi.CreateThreadActivityInput{
		Summary: "Rate limited check",
	}, "")
	var apiErr *APIError
	if !errors.As(err, &apiErr) {
		t.Fatalf("expected *APIError on 429, got %T (%v)", err, err)
	}
	if apiErr.StatusCode != http.StatusTooManyRequests || apiErr.Code != "rate_limit_exceeded" {
		t.Fatalf("unexpected 429 APIError: status=%d code=%q", apiErr.StatusCode, apiErr.Code)
	}
	if apiErr.RetryAfter == nil || *apiErr.RetryAfter != 12 {
		t.Fatalf("expected RetryAfter=12, got %v", apiErr.RetryAfter)
	}
	if apiErr.RateLimit == nil || apiErr.RateLimit.Limit == nil || *apiErr.RateLimit.Limit != 60 || apiErr.RateLimit.Remaining == nil || *apiErr.RateLimit.Remaining != 0 {
		t.Fatalf("expected RateLimit headers decoded, got %+v", apiErr.RateLimit)
	}

	statusToReturn = http.StatusInternalServerError
	_, err = client.Activity.List(ctx, primitiveapi.ListOrgMailActivityParams{})
	apiErr = nil
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusInternalServerError || apiErr.Code != "internal_error" {
		t.Fatalf("expected 500 internal_error APIError, got %T (%v)", err, err)
	}

	statusToReturn = http.StatusServiceUnavailable
	_, err = client.Activity.Actors(ctx, primitiveapi.ListMailActivityActorsParams{})
	apiErr = nil
	if !errors.As(err, &apiErr) || apiErr.StatusCode != http.StatusServiceUnavailable || apiErr.Code != "service_unavailable" {
		t.Fatalf("expected 503 service_unavailable APIError, got %T (%v)", err, err)
	}
}
