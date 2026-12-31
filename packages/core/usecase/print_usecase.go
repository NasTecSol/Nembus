package usecase

import (
	"context"
	"fmt"
	"net/http"
	"strings"

	"github.com/NasTecSol/nembus-client/utils"
	"github.com/NasTecSol/nembus-core/printing"
	"github.com/NasTecSol/nembus-core/repository"
)

// PrintUseCase orchestrates receipt printing by fetching organisation branding
// from the database, building an ESC/POS receipt, and dispatching it to the printer.
type PrintUseCase struct {
	repo *repository.Queries
}

// NewPrintUseCase creates a new PrintUseCase (repo injected per-request).
func NewPrintUseCase() *PrintUseCase {
	return &PrintUseCase{}
}

// SetRepository injects the per-request tenant repository.
func (uc *PrintUseCase) SetRepository(repo *repository.Queries) {
	uc.repo = repo
}

// PrintReceiptInput is the combined input for printing a receipt.
type PrintReceiptInput struct {
	// OrgID is the organisation whose branding (header/footer) will be applied.
	OrgID int32 `json:"org_id"`

	// Printer describes how / where to send the ESC/POS data.
	Printer printing.PrinterConfig `json:"printer"`

	// Receipt holds the transaction data (items, totals, cashier info, etc.).
	Receipt printing.ReceiptData `json:"receipt"`
}

// PrintReceipt fetches org branding, builds the receipt, and prints it.
func (uc *PrintUseCase) PrintReceipt(tx context.Context, input PrintReceiptInput) *repository.Response {
	if uc.repo == nil {
		return utils.NewResponse(utils.CodeError, "repository not set", nil)
	}

	// 1. Fetch organisation for branding
	org, err := uc.repo.GetOrganization(tx, input.OrgID)
	if err != nil {
		return utils.NewResponse(utils.CodeNotFound,
			fmt.Sprintf("organisation %d not found: %s", input.OrgID, err.Error()), nil)
	}
	// The QR on a tax receipt must come from the saved signed document. A
	// registered POS may print it while reporting is pending. Never accept an
	// arbitrary QR from the browser.
	input.Receipt.QRCodeBase64 = ""
	qrStatus := "not_applicable"
	if !strings.EqualFold(input.Receipt.Type, "Z-REPORT") && !strings.Contains(strings.ToUpper(input.Receipt.Type), "SUMMARY") {
		enabled, err := OrganizationZatcaEnabled(&org)
		if err != nil {
			qrStatus = "unavailable"
		} else if enabled {
			state, err := uc.repo.GetReceiptZatcaState(tx, input.OrgID,
				input.Receipt.SalesOrderID, input.Receipt.ReceiptNumber)
			switch {
			case err != nil:
				// A missing/invalid sale or failed lookup is not proof that
				// the transaction's terminal was unregistered.
				qrStatus = "unavailable"
			case state.Reported:
				// Historical reported invoices retain their exact saved QR
				// even after the device is deactivated or revoked.
				if state.QRCode == "" || len(state.QRCode) > 2000 {
					qrStatus = "unavailable"
				} else {
					input.Receipt.QRCodeBase64 = state.QRCode
					qrStatus = "included"
				}
			case state.RegisteredPOS:
				if state.QRCode != "" && len(state.QRCode) <= 2000 {
					input.Receipt.QRCodeBase64 = state.QRCode
					qrStatus = "pending"
				} else {
					qrStatus = "not_reported"
				}
			default:
				qrStatus = "not_applicable"
			}
		}
	}

	// Use organization currency_code from DB if receipt currency is not specified
	if input.Receipt.Currency == "" && org.CurrencyCode.Valid && strings.TrimSpace(org.CurrencyCode.String) != "" {
		input.Receipt.Currency = strings.TrimSpace(org.CurrencyCode.String)
	}

	// 2. Build ReceiptTemplate from org record
	tmpl := printing.ReceiptTemplate{
		Config: printing.DefaultReceiptTemplateConfig(),
		Header: printing.OrgHeader{
			Name:  org.Name,
			TaxID: org.TaxID.String,
		},
		Footer: printing.OrgFooter{
			ThankYou:   "Thank you for your visit!",
			ReturnNote: "Please keep this receipt for any exchange or return.",
		},
	}
	templateType := printing.ReceiptTemplateType(input.Receipt.Type)
	language := strings.TrimSpace(input.Receipt.Language)
	if language == "" {
		language = "en"
	}
	if input.Receipt.StoreID > 0 {
		if record, _, resolveErr := uc.repo.ResolveReceiptTemplate(tx, input.OrgID, int64(input.Receipt.StoreID), templateType, language); resolveErr == nil {
			if config, parseErr := printing.ParseReceiptTemplateConfig(record.Config); parseErr == nil {
				tmpl.Config = config
			}
		}
	} else if record, _, resolveErr := uc.repo.ResolveReceiptTemplate(tx, input.OrgID, 0, templateType, language); resolveErr == nil {
		if config, parseErr := printing.ParseReceiptTemplateConfig(record.Config); parseErr == nil {
			tmpl.Config = config
		}
	}

	// Populate optional header fields from LegalName / metadata
	if org.LegalName.Valid && org.LegalName.String != "" {
		// Show legal name as the sub-heading if different from name
		if org.LegalName.String != org.Name {
			tmpl.Header.Address = org.LegalName.String
		}
	}

	// 3. Build ESC/POS bytes
	receiptBytes := printing.BuildReceipt(tmpl, input.Receipt)

	// 4. Send to printer
	if err := printing.Print(input.Printer, receiptBytes); err != nil {
		return utils.NewResponse(http.StatusServiceUnavailable, "print failed: "+err.Error(), nil)
	}

	message := "receipt printed successfully"
	if qrStatus == "pending" {
		message = "receipt printed with ZATCA QR; reporting is still pending"
	} else if qrStatus == "not_reported" || qrStatus == "unavailable" {
		message = "receipt printed without ZATCA QR; reporting is not complete or QR is unavailable"
	}
	return utils.NewResponse(utils.CodeOK, message, map[string]interface{}{
		"bytes_sent":     len(receiptBytes),
		"printer":        input.Printer.Mode,
		"qr_code_base64": input.Receipt.QRCodeBase64,
		"qr_status":      qrStatus,
	})
}

// DiscoverPrinters enumerates locally installed OS printers, active COM ports, and host IPs.
func (uc *PrintUseCase) DiscoverPrinters() *repository.Response {
	result, err := printing.DiscoverPrinters()
	if err != nil {
		return utils.NewResponse(http.StatusInternalServerError, "printer discovery failed: "+err.Error(), nil)
	}
	return utils.NewResponse(utils.CodeOK, "printers discovered", result)
}

// CheckPrinterConnection tests printer reachability and Windows spooler health without printing paper.
func (uc *PrintUseCase) CheckPrinterConnection(cfg printing.PrinterConfig) *repository.Response {
	result := printing.CheckConnection(cfg)
	if !result.OK {
		return utils.NewResponse(http.StatusServiceUnavailable, result.Message, result)
	}
	return utils.NewResponse(utils.CodeOK, result.Message, result)
}
