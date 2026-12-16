package main

import (
	"context"
	"flag"
	"log"
	"os"

	"github.com/NasTecSol/nembus-client/internal/config"
	"github.com/NasTecSol/nembus-client/internal/updater"
	"github.com/NasTecSol/nembus-core/biometrics/installer"
	"github.com/NasTecSol/nembus-core/middleware/manager"
	"github.com/NasTecSol/nembus-core/repository"
	"github.com/NasTecSol/nembus-core/telemetry"

	_ "github.com/NasTecSol/nembus-client/docs/swagger" // Swagger generated docs

	"github.com/jackc/pgx/v5/pgxpool"

	"embed"

	"github.com/wailsapp/wails/v2"
	"github.com/wailsapp/wails/v2/pkg/options"
	"github.com/wailsapp/wails/v2/pkg/options/assetserver"
	wailsruntime "github.com/wailsapp/wails/v2/pkg/runtime"
)

//go:embed all:frontend/dist
var assets embed.FS

// @title           NEMBUS API
// @version         1.0
// @description     NEMBUS Backend API - Nasar Entity-driven Modular Business Unified System
// @termsOfService  http://swagger.io/terms/

// @contact.name   API Support
// @contact.url    http://www.swagger.io/support
// @contact.email  support@swagger.io

// @license.name  MIT
// @license.url   http://www.apache.org/licenses/LICENSE-2.0.html

// @host      localhost:8080
// @BasePath  /

// @securityDefinitions.apikey BearerAuth
// @in header
// @name Authorization
// @description Type "Bearer" followed by a space and JWT token.

// setupDatabase initializes and returns the master database connection pool and repository
func setupDatabase(ctx context.Context, cfg *config.Config) (*pgxpool.Pool, *repository.Queries, error) {
	if cfg.MasterDBURL == "" {
		log.Fatal("MASTER_DB_URL is not set")
	}

	poolCfg, err := pgxpool.ParseConfig(cfg.MasterDBURL)
	if err != nil {
		return nil, nil, err
	}
	telemetry.AttachPoolTracer(poolCfg, "pos-local")

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		return nil, nil, err
	}
	telemetry.RegisterPoolMetrics(pool, "pos-local")

	// Ensure legacy DB triggers that double-count cashier session balances are dropped
	_, _ = pool.Exec(ctx, "DROP TRIGGER IF EXISTS trg_update_cashier_session_balance ON pos_transactions;")
	_, _ = pool.Exec(ctx, "DROP FUNCTION IF EXISTS update_cashier_session_balance();")

	// Ensure required columns / schema patches exist
	if err := manager.PatchDatabase(ctx, pool); err != nil {
		log.Fatalf("Failed to patch local database: %v", err)
	}

	// Initialize SQLC repository
	queries := repository.New(pool)

	return pool, queries, nil
}

// Application Version & Update configuration (populated via -ldflags at build time)
var (
	Version         = "v1.0.0"
	AppUpdateKey    = ""
	CloudURL        = ""
	OTelEndpoint    = ""
	OTelIngestToken = ""
)

func main() {
	flagInstallWorker := flag.Bool("install-drivers-worker", false, "Internal elevated worker for DigitalPersona driver installation")
	flagWinBioCaptureWorker := flag.Bool("winbio-capture-worker", false, "Internal elevated worker for WBF fingerprint capture")
	flagWinBioUnitID := flag.Uint("unit-id", 0, "WinBio unit id for capture worker")
	flagWinBioTimeoutMs := flag.Int("timeout-ms", 15000, "Capture timeout for capture worker")
	flagWinBioResultFile := flag.String("result-file", "", "JSON result path for capture worker")
	flag.Parse()

	if *flagWinBioCaptureWorker {
		if *flagWinBioResultFile == "" || *flagWinBioUnitID == 0 {
			log.Fatalf("[POS] --winbio-capture-worker requires --unit-id and --result-file")
		}
		if err := installer.RunWinBioCaptureWorker(uint32(*flagWinBioUnitID), *flagWinBioTimeoutMs, *flagWinBioResultFile); err != nil {
			log.Fatalf("[POS] WinBio capture worker failed: %v", err)
		}
		os.Exit(0)
	}

	if *flagInstallWorker {
		log.Printf("[POS] Running elevated DigitalPersona driver installation worker...")
		if err := installer.InstallDrivers(); err != nil {
			log.Fatalf("[POS] Elevated driver installation failed: %v", err)
		}
		log.Printf("[POS] Driver installation completed.")
		os.Exit(0)
	}

	env := "development"
	if os.Getenv("ENV") != "" {
		env = os.Getenv("ENV")
	}
	for _, arg := range flag.Args() {
		switch arg {
		case "stg":
			env = "stg"
		case "dev":
			env = "dev"
		case "prod":
			env = "prod"
		}
	}

	cfg := config.LoadConfig(env)
	updater.PersistLaunchArgs(flag.Args())

	// Allow overriding the build-time version via environment variable so that
	// the update checker works like production during local development.
	if envVersion := os.Getenv("APP_VERSION"); envVersion != "" {
		Version = envVersion
	}

	log.Printf("Starting NEMBUS POS Client %s in %s mode on port %s", Version, cfg.Env, cfg.Port)
	// Wails Setup
	app := NewApp(Version, AppUpdateKey, CloudURL, OTelEndpoint, OTelIngestToken)

	err := wails.Run(&options.App{
		Title:  "NEMBUS",
		Width:  1024,
		Height: 768,
		AssetServer: &assetserver.Options{
			Assets: assets,
		},
		BackgroundColour: &options.RGBA{R: 27, G: 38, B: 54, A: 1},
		OnStartup:        app.startup,
		OnBeforeClose:    app.beforeClose,
		OnShutdown:       app.shutdown,
		SingleInstanceLock: &options.SingleInstanceLock{
			UniqueId: "com.nastecsol.nembus.pos-client",
			OnSecondInstanceLaunch: func(_ options.SecondInstanceData) {
				if app.ctx != nil {
					wailsruntime.WindowUnminimise(app.ctx)
					wailsruntime.Show(app.ctx)
				}
			},
		},
		Bind: []interface{}{
			app,
		},
	})

	if err != nil {
		log.Fatal("Error starting Wails:", err)
	}
}
