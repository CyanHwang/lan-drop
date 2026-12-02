package transfer

import "strings"

// ExternalPlayer describes one local video player that the browser UI can hand
// a LAN video stream to via a custom URL scheme or Android Intent URI.
//
// Templates support these placeholders resolved on the client:
//   {url}        raw absolute video URL
//   {e_url}      percent-encoded video URL
//   {scheme}     "http" or "https"
//   {no_scheme}  absolute URL without leading "http://" or "https://"
//   {e_name}     percent-encoded file name
//   {b64_url}    URL-safe Base64 (unpadded) video URL
type ExternalPlayer struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	NameZh        string   `json:"nameZh,omitempty"`
	Platforms     []string `json:"platforms"`
	Recommended   bool     `json:"recommended,omitempty"`
	Scheme        string   `json:"scheme"`
	IOSScheme     string   `json:"iosScheme,omitempty"`
	AndroidScheme string   `json:"androidScheme,omitempty"`
}

var externalPlayerCatalog = []ExternalPlayer{
	// Cross-platform & multi-OS players
	{
		ID:            "vlc",
		Name:          "VLC",
		Platforms:     []string{"windows", "macos", "linux", "ios", "android"},
		Recommended:   true,
		Scheme:        "vlc://{url}",
		IOSScheme:     "vlc-x-callback://x-callback-url/stream?url={e_url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=org.videolan.vlc;type=video/*;S.title={e_name};end",
	},
	{
		ID:            "mpv",
		Name:          "MPV",
		Platforms:     []string{"windows", "macos", "linux", "android"},
		Recommended:   true,
		Scheme:        "mpv://{url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=is.xyz.mpv;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "mpv-handler",
		Name:      "MPV (mpv-handler)",
		Platforms: []string{"windows", "macos", "linux"},
		Scheme:    "mpv://play/{b64_url}",
	},
	{
		ID:          "potplayer",
		Name:        "PotPlayer",
		Platforms:   []string{"windows"},
		Recommended: true,
		Scheme:      "potplayer://{url}",
	},
	{
		ID:          "iina",
		Name:        "IINA",
		Platforms:   []string{"macos"},
		Recommended: true,
		Scheme:      "iina://weblink?url={e_url}",
	},
	{
		ID:          "infuse",
		Name:        "Infuse",
		Platforms:   []string{"ios", "macos"},
		Recommended: true,
		Scheme:      "infuse://x-callback-url/play?url={e_url}&filename={e_name}",
	},
	{
		ID:          "senplayer",
		Name:        "SenPlayer",
		Platforms:   []string{"ios", "macos"},
		Recommended: true,
		Scheme:      "SenPlayer://x-callback-url/play?url={e_url}",
	},
	{
		ID:          "vidhub",
		Name:        "VidHub",
		Platforms:   []string{"ios", "macos", "android"},
		Recommended: true,
		Scheme:      "open-vidhub://x-callback-url/open?url={e_url}",
	},
	{
		ID:          "nplayer",
		Name:        "nPlayer",
		Platforms:   []string{"ios", "android"},
		Recommended: true,
		Scheme:      "nplayer-{url}",
	},
	{
		ID:          "mxplayer",
		Name:        "MX Player",
		Platforms:   []string{"android"},
		Recommended: true,
		Scheme:      "intent://{no_scheme}#Intent;scheme={scheme};package=com.mxtech.videoplayer.ad;type=video/*;S.title={e_name};end",
	},
	{
		ID:          "mxplayer-pro",
		Name:        "MX Player Pro",
		Platforms:   []string{"android"},
		Recommended: true,
		Scheme:      "intent://{no_scheme}#Intent;scheme={scheme};package=com.mxtech.videoplayer.pro;type=video/*;S.title={e_name};end",
	},
	{
		ID:          "fileball",
		Name:        "Fileball",
		Platforms:   []string{"ios", "macos"},
		Recommended: true,
		Scheme:      "filebox://play?url={e_url}",
	},
	{
		ID:            "ddplay",
		Name:          "DanDanPlay",
		NameZh:        "弹弹play",
		Platforms:     []string{"windows", "android"},
		Recommended:   true,
		Scheme:        "ddplay:{e_url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=com.xyoye.dandanplay;type=video/*;S.title={e_name};end",
	},
	{
		ID:          "stellarplayer",
		Name:        "StellarPlayer",
		NameZh:      "恒星播放器",
		Platforms:   []string{"windows", "macos"},
		Recommended: true,
		Scheme:      "stellarplayer://{url}",
	},
	{
		ID:          "nova",
		Name:        "Nova Video Player",
		Platforms:   []string{"android"},
		Recommended: true,
		Scheme:      "intent://{no_scheme}#Intent;scheme={scheme};package=org.courville.nova;type=video/*;S.title={e_name};end",
	},
	{
		ID:          "xplayer",
		Name:        "XPlayer",
		Platforms:   []string{"android"},
		Recommended: true,
		Scheme:      "intent://{no_scheme}#Intent;scheme={scheme};package=video.player.videoplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:          "mpvkt",
		Name:        "mpvKt",
		Platforms:   []string{"android"},
		Recommended: true,
		Scheme:      "intent://{no_scheme}#Intent;scheme={scheme};package=live.mehiz.mpvkt;type=video/*;S.title={e_name};end",
	},
	{
		ID:            "kodi",
		Name:          "Kodi",
		Platforms:     []string{"windows", "macos", "linux", "android"},
		Scheme:        "kodi://{url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=org.xbmc.kodi;type=video/*;S.title={e_name};end",
	},

	// Windows
	{
		ID:            "kmplayer",
		Name:          "KMPlayer",
		Platforms:     []string{"windows", "android"},
		Scheme:        "kmplayer://{url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=com.kmplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "mpc",
		Name:      "MPC-HC / MPC-BE",
		Platforms: []string{"windows"},
		Scheme:    "mpc://{url}",
	},

	// macOS
	{
		ID:        "movistpro",
		Name:      "Movist Pro",
		Platforms: []string{"macos"},
		Scheme:    "movistpro://{url}",
	},
	{
		ID:        "omniplayer",
		Name:      "OmniPlayer",
		Platforms: []string{"macos"},
		Scheme:    "omniplayer://weblink?url={e_url}",
	},

	// Linux
	{
		ID:        "smplayer",
		Name:      "SMPlayer",
		Platforms: []string{"linux", "windows"},
		Scheme:    "smplayer://{url}",
	},
	{
		ID:        "celluloid",
		Name:      "Celluloid",
		Platforms: []string{"linux"},
		Scheme:    "celluloid://{url}",
	},
	{
		ID:        "haruna",
		Name:      "Haruna",
		Platforms: []string{"linux"},
		Scheme:    "haruna://{url}",
	},
	{
		ID:        "clapper",
		Name:      "Clapper",
		Platforms: []string{"linux"},
		Scheme:    "clapper://{url}",
	},
	{
		ID:        "totem",
		Name:      "Videos (Totem)",
		Platforms: []string{"linux"},
		Scheme:    "totem://{url}",
	},

	// iOS / iPadOS / Apple
	{
		ID:        "outplayer",
		Name:      "Outplayer",
		Platforms: []string{"ios"},
		Scheme:    "outplayer://{url}",
	},
	{
		ID:        "forward",
		Name:      "Forward",
		Platforms: []string{"ios", "macos"},
		Scheme:    "forward://play?url={e_url}",
	},

	{
		ID:            "oplayer",
		Name:          "OPlayer",
		Platforms:     []string{"ios", "android"},
		Scheme:        "oplayer://{url}",
		AndroidScheme: "intent://{no_scheme}#Intent;scheme={scheme};package=com.olimsoft.oplayer.android;type=video/*;S.title={e_name};end",
	},

	// Android
	{
		ID:        "nextplayer",
		Name:      "Next Player",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=dev.anilbeesetti.nextplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "justplayer",
		Name:      "Just Player",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=com.brouken.player;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "reex",
		Name:      "Reex",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=xyz.re.player.ex;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "afusekt",
		Name:      "AfuseKt",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=com.attempt.afusekt;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "playit",
		Name:      "PLAYit",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=com.playit.videoplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "splayer",
		Name:      "SPlayer",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=com.ttee.leeplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "bsplayer",
		Name:      "BSPlayer",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=com.bsplayer.bspandroid.free;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "vimu",
		Name:      "Vimu Media Player",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=net.gtvbox.videoplayer;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "playerxtreme",
		Name:      "PlayerXtreme",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};package=xmw.app.playerxtreme;type=video/*;S.title={e_name};end",
	},
	{
		ID:        "android-chooser",
		Name:      "Android Intent",
		Platforms: []string{"android"},
		Scheme:    "intent://{no_scheme}#Intent;scheme={scheme};action=android.intent.action.VIEW;type=video/*;S.title={e_name};end",
	},
}

var externalPlayerByID = func() map[string]ExternalPlayer {
	m := make(map[string]ExternalPlayer, len(externalPlayerCatalog))
	for _, p := range externalPlayerCatalog {
		m[p.ID] = p
	}
	return m
}()

// ExternalPlayerCatalog returns a copy of all supported local external video players.
func ExternalPlayerCatalog() []ExternalPlayer {
	out := make([]ExternalPlayer, len(externalPlayerCatalog))
	for i, p := range externalPlayerCatalog {
		p.Platforms = append([]string(nil), p.Platforms...)
		out[i] = p
	}
	return out
}

// NormalizeExternalPlayers drops unknown ids, deduplicates, and returns them
// in canonical catalog order. Always returns a non-nil slice so JSON marshals
// to [] rather than null.
func NormalizeExternalPlayers(ids []string) []string {
	want := make(map[string]bool, len(ids))
	for _, raw := range ids {
		id := strings.ToLower(strings.TrimSpace(raw))
		if _, ok := externalPlayerByID[id]; ok {
			want[id] = true
		}
	}
	out := make([]string, 0, len(want))
	for _, p := range externalPlayerCatalog {
		if want[p.ID] {
			out = append(out, p.ID)
		}
	}
	return out
}

// EnabledExternalPlayers resolves a list of player ids into full definitions.
func EnabledExternalPlayers(ids []string) []ExternalPlayer {
	norm := NormalizeExternalPlayers(ids)
	out := make([]ExternalPlayer, 0, len(norm))
	for _, id := range norm {
		if p, ok := externalPlayerByID[id]; ok {
			p.Platforms = append([]string(nil), p.Platforms...)
			out = append(out, p)
		}
	}
	return out
}
