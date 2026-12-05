package api

import (
	"context"

	ht "github.com/ogen-go/ogen/http"
	"github.com/ogen-go/ogen/ogenerrors"
)

// Default production hosts. Two hosts exist because /send-mail needs a
// larger request body cap than host 1 has; host 2 accepts about 30 MiB.
// Host 1 carries everything else.
// Customers don't see this split: the top-level primitive.Client
// routes /send-mail to host 2 internally via a second underlying
// generated client, every other operation routes to host 1.
//
// Both base URLs are independently overridable via primitive.ClientOptions.
// Override is for internal staging/local testing; not part of the
// publicly-supported surface.
const (
	DefaultAPIBaseURL1 = "https://www.primitive.dev/api/v1"
	DefaultAPIBaseURL2 = "https://api.primitive.dev/v1"
	// DefaultBaseURL is a back-compat alias for DefaultAPIBaseURL1.
	DefaultBaseURL = DefaultAPIBaseURL1
)

type StaticTokenSource struct {
	APIKey             string
	DownloadTokenValue string
}

func NewStaticTokenSource(apiKey string, downloadToken string) StaticTokenSource {
	return StaticTokenSource{
		APIKey:             apiKey,
		DownloadTokenValue: downloadToken,
	}
}

func (s StaticTokenSource) BearerAuth(_ context.Context, _ OperationName) (BearerAuth, error) {
	if s.APIKey == "" {
		return BearerAuth{}, ogenerrors.ErrSkipClientSecurity
	}

	return BearerAuth{Token: s.APIKey}, nil
}

func (s StaticTokenSource) DownloadToken(_ context.Context, _ OperationName) (DownloadToken, error) {
	if s.DownloadTokenValue == "" {
		return DownloadToken{}, ogenerrors.ErrSkipClientSecurity
	}

	return DownloadToken{APIKey: s.DownloadTokenValue}, nil
}

func NewAPIClient(apiKey string, opts ...ClientOption) (*Client, error) {
	return NewClient(DefaultBaseURL, NewStaticTokenSource(apiKey, ""), opts...)
}

// WithClientWrapper wraps whichever ht.Client was configured by earlier ClientOptions.
func WithClientWrapper(wrap func(ht.Client) ht.Client) ClientOption {
	return optionFunc[clientConfig](func(cfg *clientConfig) {
		if wrap == nil {
			return
		}
		if wrapped := wrap(cfg.Client); wrapped != nil {
			cfg.Client = wrapped
		}
	})
}
