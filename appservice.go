//go:build !server

package main

import (
	"errors"
	"fmt"
	"path/filepath"
	"strings"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/CyanHwang/lan-drop/internal/config"
	"github.com/CyanHwang/lan-drop/internal/i18n"
	"github.com/CyanHwang/lan-drop/internal/transfer"
)

// ViewOptions are the listing filters the user controls from the desktop.
type ViewOptions struct {
	ShowHidden   bool   `json:"showHidden"`
	ShowDotfiles bool   `json:"showDotfiles"`
	Filter       string `json:"filter"`
}

// repoURL is the project page opened from the top bar.
const repoURL = "https://github.com/CyanHwang/lan-drop"

// AppService is the bridge between the React desktop UI and the LAN server.
// It owns the transfer.Server lifetime, the persisted share list, and re-emits
// transfer progress as Wails events.
type AppService struct {
	mu   sync.Mutex
	app  *application.App
	srv  *transfer.Server
	lang i18n.Lang
	// onLangChange lets the shell rebuild the tray menu after a switch.
	onLangChange func(i18n.Lang)
	// quit exits the process; wired by main so it can set the exit flag first.
	quit func()
}

func NewAppService() *AppService {
	// EnsureLanguage detects the OS language and writes it to lan-drop.ini the
	// first time, so the UI has a concrete language from the very first frame.
	return &AppService{lang: i18n.Resolve(config.EnsureLanguage())}
}

func (a *AppService) attach(app *application.App) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.app = app
	a.srv = transfer.New(func(name string, data any) {
		app.Event.Emit(name, data)
	})
	a.srv.SetLanguage(a.lang)
}

// setQuitHook registers the function that terminates the process.
func (a *AppService) setQuitHook(fn func()) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.quit = fn
}

// Quit closes the application completely: window, tray icon and LAN server.
// Unlike closing the window, this ends the process.
func (a *AppService) Quit() {
	a.mu.Lock()
	fn := a.quit
	a.mu.Unlock()
	if fn != nil {
		fn()
	}
}

// setLangChangeHook registers a callback fired whenever the language changes.
func (a *AppService) setLangChangeHook(fn func(i18n.Lang)) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.onLangChange = fn
}

// L returns the active UI language.
func (a *AppService) L() i18n.Lang {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.lang == "" {
		return i18n.EN
	}
	return a.lang
}

// err builds a localised error for the UI.
func (a *AppService) err(m i18n.Msg, args ...any) error {
	return errors.New(i18n.T(a.L(), m, args...))
}

// ViewOptions returns the persisted listing filters.
func (a *AppService) ViewOptions() ViewOptions {
	cfg := config.Load()
	return ViewOptions{
		ShowHidden:   cfg.ShowHidden,
		ShowDotfiles: cfg.ShowDotfiles,
		Filter:       cfg.Filter,
	}
}

// SetViewOptions persists the filters and, when the server is already running,
// applies them without a restart — the next listing request picks them up.
func (a *AppService) SetViewOptions(o ViewOptions) (ViewOptions, error) {
	cfg := config.Load()
	cfg.ShowHidden = o.ShowHidden
	cfg.ShowDotfiles = o.ShowDotfiles
	cfg.Filter = o.Filter
	if err := config.Save(cfg); err != nil {
		return ViewOptions{}, a.err(i18n.ErrConfigWrite, err)
	}

	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv != nil {
		srv.SetViewOptions(o.ShowHidden, o.ShowDotfiles)
		srv.SetFilter(o.Filter)
	}
	return o, nil
}

// ThumbInfo describes the preview-image feature for the desktop window: whether
// it is on, whether ffmpeg was found, and what the cache currently occupies.
// The window needs all three to decide what to render — the cache can hold
// files even while the feature is off, and clearing them is a separate action.
type ThumbInfo struct {
	Enabled bool  `json:"enabled"`
	Ffmpeg  bool  `json:"ffmpeg"`
	Files   int   `json:"files"`
	Bytes   int64 `json:"bytes"`
}

// ThumbInfo reports the current preview settings and cache usage.
func (a *AppService) ThumbInfo() ThumbInfo {
	cfg := config.Load()
	files, bytes := transfer.ThumbCacheStats()
	return ThumbInfo{
		Enabled: cfg.Thumbnails,
		Ffmpeg:  transfer.FfmpegPath() != "",
		Files:   files,
		Bytes:   bytes,
	}
}

// SetThumbnails is the preview switch: listing thumbnails and the in-page
// viewer together. Off means a plain file transfer — no icons, no preview
// requests, nothing to click open — and the cache is deleted with it, since
// the setting is the user saying they do not want this server decoding images.
// It works with the service stopped: the value is read again on the next Start.
func (a *AppService) SetThumbnails(on bool) (ThumbInfo, error) {
	cfg := config.Load()
	cfg.Thumbnails = on
	if err := config.Save(cfg); err != nil {
		return ThumbInfo{}, a.err(i18n.ErrConfigWrite, err)
	}

	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv != nil {
		srv.SetThumbnails(on)
	}
	if !on {
		// Both tiers: a running server would otherwise keep serving the
		// previews it already had in memory, and turning the switch back on
		// would show the same icons as before.
		a.purgeThumbs(srv)
	}
	return a.ThumbInfo(), nil
}

// ExternalPlayerCatalog returns every built-in local video player option for
// the desktop settings modal.
func (a *AppService) ExternalPlayerCatalog() []transfer.ExternalPlayer {
	return transfer.ExternalPlayerCatalog()
}

// ExternalPlayers returns the persisted list of enabled external video players.
func (a *AppService) ExternalPlayers() []string {
	return transfer.NormalizeExternalPlayers(config.Load().ExternalPlayers)
}

// SetExternalPlayers persists the enabled local video players and applies them
// immediately to the running LAN server.
func (a *AppService) SetExternalPlayers(ids []string) ([]string, error) {
	norm := transfer.NormalizeExternalPlayers(ids)
	cfg := config.Load()
	cfg.ExternalPlayers = norm
	if err := config.Save(cfg); err != nil {
		return nil, a.err(i18n.ErrConfigWrite, err)
	}

	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv != nil {
		srv.SetExternalPlayers(norm)
	}
	return norm, nil
}

// ClearThumbCache deletes generated previews without touching the switch. The
// window offers it while the feature is off, which is when a leftover cache is
// otherwise invisible.
func (a *AppService) ClearThumbCache() (ThumbInfo, error) {
	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if _, err := a.purgeThumbs(srv); err != nil {
		return a.ThumbInfo(), err
	}
	return a.ThumbInfo(), nil
}

// purgeThumbs clears the memory tier as well whenever a server is holding one.
func (a *AppService) purgeThumbs(srv *transfer.Server) (int64, error) {
	if srv != nil {
		return srv.ClearThumbCache()
	}
	return transfer.PurgeThumbCache()
}

// Language returns the active UI language tag ("en" or "zh-Hans").
func (a *AppService) Language() string {
	return string(a.L())
}

// SetLanguage persists the choice to lan-drop.ini and applies it immediately.
// Returns the language in effect so the UI can re-render without a second call.
func (a *AppService) SetLanguage(tag string) (string, error) {
	next, ok := i18n.Normalize(strings.TrimSpace(tag))
	if !ok {
		return "", fmt.Errorf("unsupported language: %s", tag)
	}
	if err := config.SetLanguage(string(next)); err != nil {
		return "", a.err(i18n.ErrConfigWrite, err)
	}

	a.mu.Lock()
	a.lang = next
	srv := a.srv
	hook := a.onLangChange
	a.mu.Unlock()

	if srv != nil {
		srv.SetLanguage(next)
	}
	if hook != nil {
		hook(next)
	}
	return string(next), nil
}

// ServiceShutdown stops the listener when the app quits.
func (a *AppService) ServiceShutdown() error {
	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv == nil {
		return nil
	}
	return srv.Stop()
}

// Shares returns the persisted share list.
func (a *AppService) Shares() []transfer.Share {
	return config.Load().Shares
}

// AddShare opens the native directory picker and appends the choice. Returns
// the full list so the UI can re-render from a single source of truth.
func (a *AppService) AddShare() ([]transfer.Share, error) {
	a.mu.Lock()
	app := a.app
	a.mu.Unlock()
	if app == nil {
		return nil, a.err(i18n.ErrAppNotReady)
	}

	dir, err := app.Dialog.OpenFile().
		SetTitle(i18n.T(a.L(), i18n.DialogPickFolder)).
		CanChooseFiles(false).
		CanChooseDirectories(true).
		CanCreateDirectories(true).
		PromptForSingleSelection()
	if err != nil {
		// Closing the picker is a normal outcome, not a failure worth surfacing.
		if isDialogCancelled(err) {
			return config.Load().Shares, nil
		}
		return nil, err
	}

	cfg := config.Load()
	if dir == "" {
		// Some platforms return an empty path instead of an error on cancel.
		return cfg.Shares, nil
	}

	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, a.err(i18n.ErrInvalidPath, err)
	}
	id := transfer.ShareID(abs)
	for _, sh := range cfg.Shares {
		if sh.ID == id {
			return cfg.Shares, nil
		}
	}

	cfg.Shares = append(cfg.Shares, transfer.Share{
		ID:   id,
		Name: uniqueName(cfg.Shares, filepath.Base(abs)),
		Path: abs,
	})
	if err := config.Save(cfg); err != nil {
		return nil, a.err(i18n.ErrConfigWrite, err)
	}
	return cfg.Shares, nil
}

func (a *AppService) RemoveShare(id string) ([]transfer.Share, error) {
	cfg := config.Load()
	kept := make([]transfer.Share, 0, len(cfg.Shares))
	for _, sh := range cfg.Shares {
		if sh.ID != id {
			kept = append(kept, sh)
		}
	}
	cfg.Shares = kept
	if err := config.Save(cfg); err != nil {
		return nil, a.err(i18n.ErrConfigWrite, err)
	}
	return cfg.Shares, nil
}

// Start serves every persisted share on the LAN.
func (a *AppService) Start(port int) (transfer.Info, error) {
	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv == nil {
		return transfer.EmptyInfo(), a.err(i18n.ErrAppNotReady)
	}
	cfg := config.Load()
	return srv.StartWithOptions(cfg.Shares, transfer.StartOptions{
		Port:            port,
		Lang:            i18n.Resolve(cfg.Language),
		ShowHidden:      cfg.ShowHidden,
		ShowDotfiles:    cfg.ShowDotfiles,
		Filter:          cfg.Filter,
		Thumbnails:      cfg.Thumbnails,
		ExternalPlayers: cfg.ExternalPlayers,
	})
}

func (a *AppService) Stop() (transfer.Info, error) {
	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv == nil {
		return transfer.EmptyInfo(), a.err(i18n.ErrAppNotReady)
	}
	if err := srv.Stop(); err != nil {
		return transfer.EmptyInfo(), err
	}
	return srv.Info(), nil
}

func (a *AppService) Status() transfer.Info {
	a.mu.Lock()
	srv := a.srv
	a.mu.Unlock()
	if srv == nil {
		return transfer.EmptyInfo()
	}
	return srv.Info()
}

// CopyText puts arbitrary text on the system clipboard. The WebView clipboard
// API is unreliable without a secure origin, so the UI goes through Go.
func (a *AppService) CopyText(text string) error {
	a.mu.Lock()
	app := a.app
	a.mu.Unlock()
	if app == nil {
		return a.err(i18n.ErrAppNotReady)
	}
	if !app.Clipboard.SetText(text) {
		return a.err(i18n.ErrClipboard)
	}
	return nil
}

// OpenRepository opens the project page in the system browser. The URL is a
// constant rather than a parameter: the frontend never gets to open arbitrary
// links through the app.
func (a *AppService) OpenRepository() error {
	a.mu.Lock()
	app := a.app
	a.mu.Unlock()
	if app == nil {
		return a.err(i18n.ErrAppNotReady)
	}
	return app.Browser.OpenURL(repoURL)
}

// OpenInBrowser opens the share URL in the system browser.
func (a *AppService) OpenInBrowser() error {
	a.mu.Lock()
	app, srv := a.app, a.srv
	a.mu.Unlock()
	if app == nil || srv == nil {
		return a.err(i18n.ErrAppNotReady)
	}
	info := srv.Info()
	if !info.Running || len(info.URLs) == 0 {
		return a.err(i18n.ErrServiceNotRunning)
	}
	return app.Browser.OpenURL(info.URLs[0])
}

// RevealShare opens one shared folder in the OS file manager.
func (a *AppService) RevealShare(id string) error {
	a.mu.Lock()
	app, srv := a.app, a.srv
	a.mu.Unlock()
	if app == nil || srv == nil {
		return a.err(i18n.ErrAppNotReady)
	}
	for _, sh := range srv.Info().Shares {
		if sh.ID == id {
			return app.Browser.OpenFile(sh.Path)
		}
	}
	return a.err(i18n.ErrShareNotFound)
}

// isDialogCancelled reports whether err is the "user closed the picker" signal.
// Wails surfaces it as a plain error with no typed sentinel, so the message is
// the only thing to match on.
func isDialogCancelled(err error) bool {
	if err == nil {
		return false
	}
	msg := strings.ToLower(err.Error())
	return strings.Contains(msg, "cancel") || strings.Contains(msg, "取消")
}

// uniqueName avoids duplicate labels in the share list.
func uniqueName(existing []transfer.Share, base string) string {
	if base == "" || base == "." || base == string(filepath.Separator) {
		base = "Shared folder"
	}
	used := make(map[string]bool, len(existing))
	for _, sh := range existing {
		used[sh.Name] = true
	}
	if !used[base] {
		return base
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s (%d)", base, i)
		if !used[candidate] {
			return candidate
		}
	}
}
