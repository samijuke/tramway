package main

import (
	"embed"
	"log"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	"github.com/wailsapp/wails/v2/pkg/options/windows"
)

//go:embed all:frontend/dist
var assets embed.FS

func main() {
	app := NewApp()

	err := wails.Run(&options.App{
		Title:         "Termify",
		Width:         1320,
		Height:        840,
		MinWidth:      940,
		MinHeight:     560,
		Frameless:     true,
		DisableResize: false,
		AssetServer:   &assetserver.Options{Assets: assets},
		// Fully transparent so the Mica backdrop of the OS shows through.
		BackgroundColour: &options.RGBA{R: 0, G: 0, B: 0, A: 0},
		OnStartup:        app.startup,
		OnShutdown:       app.shutdown,
		Bind:             []any{app},
		Windows: &windows.Options{
			WebviewIsTransparent:              true,
			WindowIsTranslucent:               true,
			BackdropType:                      windows.Mica,
			Theme:                             windows.SystemDefault,
			DisableFramelessWindowDecorations: false,
			DisablePinchZoom:                  true,
			WindowClassName:                   "TermifyWindow",
		},
	})
	if err != nil {
		log.Fatal(err)
	}
}
