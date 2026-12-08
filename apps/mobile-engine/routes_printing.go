package mobileengine

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/NasTecSol/nembus-core/printing"
	"github.com/NasTecSol/nembus-core/telemetry"
	"github.com/gin-gonic/gin"
)

const (
	defaultLANPrinterPort    = 9100
	lanDialTimeout           = 5 * time.Second
	lanWriteTimeout          = 5 * time.Second
	maxPrintRequestBodyBytes = 1 << 20    // 1 MB
	maxDecodedESCPOSBytes    = 512 * 1024 // 512 KB
)

// allowLoopbackPrinterForTest is an unexported test hook that permits loopback
// TCP printer targets in unit tests while production strictly enforces private
// LAN IPs (RFC 1918 / RFC 4193 ULA).
var allowLoopbackPrinterForTest bool

func isFiniteNonNeg(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v >= 0
}

func isFinitePos(v float64) bool {
	return !math.IsNaN(v) && !math.IsInf(v, 0) && v > 0
}

func round2(v float64) float64 {
	return math.Round(v*100) / 100
}

func nowRFC3339() string {
	return time.Now().UTC().Format(time.RFC3339)
}

func respondOK(c *gin.Context, data interface{}) {
	c.JSON(http.StatusOK, apiResponse{
		Code:    http.StatusOK,
		Message: "OK",
		Data:    data,
	})
}

func respondErr(c *gin.Context, status int, msg string) {
	c.JSON(status, apiResponse{
		Code:    status,
		Message: msg,
		Data:    nil,
	})
}

// registerPrintingRoutes registers mobile ESC/POS receipt generation (for
// Capacitor Bluetooth streaming) and direct TCP LAN thermal printing routes.
func (e *EngineInstance) registerPrintingRoutes(api *gin.RouterGroup) {
	m := api.Group("/mobile/print")
	m.POST("/escpos", e.handleGenerateESCPOS)
	m.POST("/lan", e.handlePrintLAN)
}

type printReceiptItem struct {
	Name      string   `json:"name"`
	Quantity  *float64 `json:"quantity"`
	Qty       *float64 `json:"qty"`
	UnitPrice *float64 `json:"unit_price"`
	Price     *float64 `json:"price"`
}

type escposReceiptRequest struct {
	Type          string             `json:"type"`
	StoreName     string             `json:"store_name"`
	StoreAddress  string             `json:"store_address"`
	StorePhone    string             `json:"store_phone"`
	Website       string             `json:"website"`
	VATNumber     string             `json:"vat_number"`
	TaxID         string             `json:"tax_id"`
	InvoiceNumber string             `json:"invoice_number"`
	ReceiptNumber string             `json:"receipt_number"`
	InvoiceUUID   string             `json:"invoice_uuid"`
	Timestamp     string             `json:"timestamp"`
	Cashier       string             `json:"cashier"`
	Terminal      string             `json:"terminal"`
	Customer      string             `json:"customer"`
	Items         []printReceiptItem `json:"items"`
	Subtotal      float64            `json:"subtotal"`
	Discount      float64            `json:"discount"`
	Tax           float64            `json:"tax"`
	TaxRate       float64            `json:"tax_rate"`
	Total         float64            `json:"total"`
	Paid          float64            `json:"paid"`
	PaymentMethod string             `json:"payment_method"`
	Currency      string             `json:"currency"`
	Barcode       string             `json:"barcode"`
	ZATCAQRBase64 string             `json:"zatca_qr_base64"`
	QRCodeBase64  string             `json:"qr_code_base64"`
	PaperWidthMM  int                `json:"paper_width_mm"`
	FooterLines   []string           `json:"footer_lines"`
}

type lanPrintRequest struct {
	Host         string                `json:"host"`
	Port         int                   `json:"port"`
	Receipt      *escposReceiptRequest `json:"receipt,omitempty"`
	ESCPOSBase64 string                `json:"escpos_base64,omitempty"`
}

// encodeZATCAPhase1TLV encodes the 5 standard ZATCA Phase-1 TLV fields locally
// (zero external APIs) and returns the Base64-encoded TLV payload:
//
//	Tag 1: Seller Name
//	Tag 2: VAT Registration Number
//	Tag 3: Timestamp (ISO-8601)
//	Tag 4: Invoice Total (with VAT)
//	Tag 5: VAT Total
func encodeZATCAPhase1TLV(sellerName, vatNumber, timestamp string, total, vat float64) string {
	fields := []struct {
		tag byte
		val string
	}{
		{1, strings.TrimSpace(sellerName)},
		{2, strings.TrimSpace(vatNumber)},
		{3, strings.TrimSpace(timestamp)},
		{4, fmt.Sprintf("%.2f", total)},
		{5, fmt.Sprintf("%.2f", vat)},
	}

	var buf bytes.Buffer
	for _, f := range fields {
		b := trimUTF8Bytes(f.val, 255)
		buf.WriteByte(f.tag)
		buf.WriteByte(byte(len(b)))
		buf.Write(b)
	}
	return base64.StdEncoding.EncodeToString(buf.Bytes())
}

func trimUTF8Bytes(s string, maxBytes int) []byte {
	b := []byte(s)
	if len(b) <= maxBytes {
		return b
	}
	cut := maxBytes
	for cut > 0 && !utf8.RuneStart(b[cut]) {
		cut--
	}
	return b[:cut]
}

func buildReceiptESCPOS(req *escposReceiptRequest) ([]byte, string) {
	if req == nil {
		return nil, "RECEIPT_PAYLOAD_REQUIRED"
	}

	storeName := strings.TrimSpace(req.StoreName)
	vatNumber := strings.TrimSpace(req.VATNumber)
	if vatNumber == "" {
		vatNumber = strings.TrimSpace(req.TaxID)
	}
	invoiceNumber := strings.TrimSpace(req.InvoiceNumber)
	if invoiceNumber == "" {
		invoiceNumber = strings.TrimSpace(req.ReceiptNumber)
	}
	invoiceUUID := strings.TrimSpace(req.InvoiceUUID)
	if invoiceNumber == "" {
		invoiceNumber = invoiceUUID
	}

	if storeName == "" && invoiceNumber == "" {
		return nil, "STORE_NAME_OR_INVOICE_NUMBER_REQUIRED"
	}

	if !isFiniteNonNeg(req.Subtotal) || !isFiniteNonNeg(req.Discount) ||
		!isFiniteNonNeg(req.Tax) || !isFiniteNonNeg(req.TaxRate) ||
		!isFiniteNonNeg(req.Total) || !isFiniteNonNeg(req.Paid) {
		return nil, "INVALID_RECEIPT_AMOUNTS"
	}

	items := make([]printing.LineItem, 0, len(req.Items))
	computedSubtotal := 0.0
	for _, it := range req.Items {
		name := strings.TrimSpace(it.Name)
		if name == "" {
			return nil, "ITEM_NAME_REQUIRED"
		}
		qty := 0.0
		if it.Quantity != nil {
			qty = *it.Quantity
		} else if it.Qty != nil {
			qty = *it.Qty
		}
		if !isFinitePos(qty) {
			return nil, "INVALID_ITEM_QUANTITY"
		}
		price := 0.0
		if it.UnitPrice != nil {
			price = *it.UnitPrice
		} else if it.Price != nil {
			price = *it.Price
		}
		if !isFiniteNonNeg(price) {
			return nil, "INVALID_ITEM_PRICE"
		}
		computedSubtotal += qty * price
		items = append(items, printing.LineItem{
			Name:  name,
			Qty:   qty,
			Price: price,
		})
	}

	subtotal := req.Subtotal
	if subtotal == 0 && computedSubtotal > 0 {
		subtotal = round2(computedSubtotal)
	}
	netAfterDisc := math.Max(0, subtotal-req.Discount)
	taxRate := req.TaxRate
	if taxRate == 0 && req.Tax > 0 && netAfterDisc > 0 {
		taxRate = req.Tax / netAfterDisc
	}
	taxAmt := req.Tax
	if taxAmt == 0 && taxRate > 0 {
		taxAmt = round2(netAfterDisc * taxRate)
	}
	totalAmt := req.Total
	if totalAmt == 0 {
		totalAmt = round2(netAfterDisc + taxAmt)
	}
	paidAmt := req.Paid
	if paidAmt == 0 {
		paidAmt = totalAmt
	}

	qrBase64 := strings.TrimSpace(req.ZATCAQRBase64)
	if qrBase64 == "" {
		qrBase64 = strings.TrimSpace(req.QRCodeBase64)
	}
	if qrBase64 != "" {
		if len(qrBase64) > 2000 {
			return nil, "ZATCA_QR_TOO_LONG"
		}
		if _, err := base64.StdEncoding.DecodeString(qrBase64); err != nil {
			return nil, "INVALID_ZATCA_QR_BASE64"
		}
	} else if storeName != "" && vatNumber != "" {
		ts := strings.TrimSpace(req.Timestamp)
		if ts == "" {
			ts = nowRFC3339()
		}
		qrBase64 = encodeZATCAPhase1TLV(storeName, vatNumber, ts, totalAmt, taxAmt)
	}

	cfg := printing.DefaultReceiptTemplateConfig()
	if req.PaperWidthMM == 58 || req.PaperWidthMM == 80 {
		cfg.PaperWidthMM = req.PaperWidthMM
	}
	if len(req.FooterLines) > 0 {
		cfg.FooterLines = req.FooterLines
	}

	tmpl := printing.ReceiptTemplate{
		Header: printing.OrgHeader{
			Name:    storeName,
			Address: strings.TrimSpace(req.StoreAddress),
			Phone:   strings.TrimSpace(req.StorePhone),
			TaxID:   vatNumber,
			Website: strings.TrimSpace(req.Website),
		},
		Config: cfg,
	}

	currency := strings.TrimSpace(req.Currency)
	if currency == "" {
		currency = "SAR"
	}

	data := printing.ReceiptData{
		Type:          strings.TrimSpace(req.Type),
		ReceiptNumber: invoiceNumber,
		SalesOrderID:  invoiceUUID,
		Cashier:       strings.TrimSpace(req.Cashier),
		Terminal:      strings.TrimSpace(req.Terminal),
		Customer:      strings.TrimSpace(req.Customer),
		Items:         items,
		Discount:      round2(req.Discount),
		TaxRate:       taxRate,
		Paid:          round2(paidAmt),
		PaymentMethod: strings.TrimSpace(req.PaymentMethod),
		Barcode:       strings.TrimSpace(req.Barcode),
		QRCodeBase64:  qrBase64,
		Currency:      currency,
	}

	return printing.BuildReceipt(tmpl, data), ""
}

func isValidPrinterHost(host string) bool {
	h := strings.TrimSpace(host)
	if h == "" || len(h) > 253 {
		return false
	}
	if strings.ContainsAny(h, " \t\r\n/\\:@") {
		// Allow raw IPv6 addresses (which contain ':') via net.ParseIP
		if ip := net.ParseIP(h); ip != nil {
			return true
		}
		return false
	}
	if ip := net.ParseIP(h); ip != nil {
		return true
	}

	// RFC 1123 hostname validation
	trimmed := strings.TrimSuffix(h, ".")
	if trimmed == "" {
		return false
	}
	labels := strings.Split(trimmed, ".")
	for _, label := range labels {
		if len(label) == 0 || len(label) > 63 {
			return false
		}
		if label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for i := 0; i < len(label); i++ {
			ch := label[i]
			isAlphaNum := (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')
			if !isAlphaNum && ch != '-' {
				return false
			}
		}
	}
	return true
}

func isAllowedPrinterIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsUnspecified() || ip.IsMulticast() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() {
		return false
	}
	if ip.IsLoopback() {
		return allowLoopbackPrinterForTest
	}
	return ip.IsPrivate()
}

func resolveAllowedPrinterIP(ctx context.Context, host string) (net.IP, int, string) {
	addrs, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(addrs) == 0 {
		return nil, http.StatusBadGateway, "PRINTER_HOST_UNRESOLVABLE"
	}
	for _, addr := range addrs {
		if isAllowedPrinterIP(addr.IP) {
			return addr.IP, 0, ""
		}
	}
	return nil, http.StatusBadRequest, "PRINTER_HOST_NOT_ALLOWED"
}

func (e *EngineInstance) handleGenerateESCPOS(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPrintRequestBodyBytes)
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			respondErr(c, http.StatusRequestEntityTooLarge, "REQUEST_BODY_TOO_LARGE")
			return
		}
		respondErr(c, http.StatusBadRequest, "INVALID_REQUEST_BODY")
		return
	}

	var envelope struct {
		Receipt *escposReceiptRequest `json:"receipt"`
	}
	if err := json.Unmarshal(bodyBytes, &envelope); err != nil {
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	var req *escposReceiptRequest
	if envelope.Receipt != nil {
		req = envelope.Receipt
	} else {
		var flat escposReceiptRequest
		if err := json.Unmarshal(bodyBytes, &flat); err != nil {
			respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
			return
		}
		req = &flat
	}

	raw, errCode := buildReceiptESCPOS(req)
	if errCode != "" {
		respondErr(c, http.StatusBadRequest, errCode)
		return
	}

	respondOK(c, map[string]interface{}{
		"escpos_base64": base64.StdEncoding.EncodeToString(raw),
		"byte_length":   len(raw),
	})
}

func (e *EngineInstance) handlePrintLAN(c *gin.Context) {
	printStart := time.Now()
	printStatus := "error"
	defer func() {
		durMs := float64(time.Since(printStart).Microseconds()) / 1000.0
		tenant := strings.TrimSpace(c.GetHeader("x-tenant-id"))
		if tenant == "" {
			tenant = telemetry.DynamicTenantSlug()
		}
		telemetry.RecordMobilePrint(c.Request.Context(), tenant, "lan", printStatus, durMs)
	}()

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPrintRequestBodyBytes)
	var req lanPrintRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			respondErr(c, http.StatusRequestEntityTooLarge, "REQUEST_BODY_TOO_LARGE")
			return
		}
		respondErr(c, http.StatusBadRequest, "INVALID_JSON_PAYLOAD")
		return
	}

	host := strings.TrimSpace(req.Host)
	if !isValidPrinterHost(host) {
		respondErr(c, http.StatusBadRequest, "INVALID_PRINTER_HOST")
		return
	}

	port := req.Port
	if port == 0 {
		port = defaultLANPrinterPort
	}
	if port < 1 || port > 65535 {
		respondErr(c, http.StatusBadRequest, "INVALID_PRINTER_PORT")
		return
	}

	var raw []byte
	if b64 := strings.TrimSpace(req.ESCPOSBase64); b64 != "" {
		if base64.StdEncoding.DecodedLen(len(b64)) > maxDecodedESCPOSBytes+2 {
			respondErr(c, http.StatusBadRequest, "ESCPOS_PAYLOAD_TOO_LARGE")
			return
		}
		decoded, err := base64.StdEncoding.DecodeString(b64)
		if err != nil || len(decoded) == 0 {
			respondErr(c, http.StatusBadRequest, "INVALID_ESCPOS_BASE64")
			return
		}
		if len(decoded) > maxDecodedESCPOSBytes {
			respondErr(c, http.StatusBadRequest, "ESCPOS_PAYLOAD_TOO_LARGE")
			return
		}
		raw = decoded
	} else if req.Receipt != nil {
		var errCode string
		raw, errCode = buildReceiptESCPOS(req.Receipt)
		if errCode != "" {
			respondErr(c, http.StatusBadRequest, errCode)
			return
		}
	} else {
		respondErr(c, http.StatusBadRequest, "RECEIPT_OR_ESCPOS_BASE64_REQUIRED")
		return
	}

	targetIP, statusCode, errCode := resolveAllowedPrinterIP(c.Request.Context(), host)
	if errCode != "" {
		respondErr(c, statusCode, errCode)
		return
	}

	dialer := &net.Dialer{Timeout: lanDialTimeout}
	addr := net.JoinHostPort(targetIP.String(), strconv.Itoa(port))
	conn, err := dialer.DialContext(c.Request.Context(), "tcp", addr)
	if err != nil {
		respondErr(c, http.StatusBadGateway, "PRINTER_UNREACHABLE")
		return
	}
	defer conn.Close()

	if err := conn.SetWriteDeadline(time.Now().Add(lanWriteTimeout)); err != nil {
		respondErr(c, http.StatusBadGateway, "PRINTER_DEADLINE_FAILED")
		return
	}

	written := 0
	for written < len(raw) {
		n, writeErr := conn.Write(raw[written:])
		written += n
		if writeErr != nil {
			respondErr(c, http.StatusBadGateway, "PRINTER_WRITE_FAILED")
			return
		}
	}

	printStatus = "ok"
	respondOK(c, map[string]interface{}{
		"host":          host,
		"port":          port,
		"bytes_written": written,
		"status":        "printed",
	})
}
