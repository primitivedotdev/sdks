package primitive

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/google/uuid"
	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v2/api"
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
		Summary: "Anchored to email",
	}, ""); err != nil {
		t.Fatalf("LogEmail failed: %v", err)
	}

	updated, err := client.Activity.Update(ctx, threadID, activityID, &primitiveapi.UpdateThreadActivityInput{
		Status: primitiveapi.NewOptThreadActivityStatus(primitiveapi.ThreadActivityStatusNeedsReview),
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
}
