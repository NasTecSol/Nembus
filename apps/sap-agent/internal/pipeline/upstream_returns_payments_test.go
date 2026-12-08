package pipeline

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/NasTecSol/nembus-sap-agent/config"
	"github.com/NasTecSol/nembus-sap-agent/internal/nembus"
	"github.com/NasTecSol/nembus-sap-agent/internal/sap"
	"github.com/google/uuid"
)

type stubReturnNembusClient struct {
	NembusClient
	lines         []nembus.SalesReturnLine
	origDocEntry  int
	markedEntry   int
	markedDocNum  int
}

func (s *stubReturnNembusClient) FetchSalesReturnLines(_ context.Context, _ uuid.UUID) ([]nembus.SalesReturnLine, error) {
	return s.lines, nil
}
func (s *stubReturnNembusClient) FetchOriginalSAPDocEntry(_ context.Context, _ uuid.UUID) (int, error) {
	return s.origDocEntry, nil
}
func (s *stubReturnNembusClient) MarkSalesReturnPostedToSAP(_ context.Context, _ uuid.UUID, docEntry, docNum int) error {
	s.markedEntry = docEntry
	s.markedDocNum = docNum
	return nil
}

type stubReturnSAPClient struct {
	SAPClient
	postMemoCalls int
	lastMemoReq   *sap.SAPInvoiceRequest
	baseLine      int
	failClosedOnce bool
}

func (s *stubReturnSAPClient) ResolveWarehouseBinAllocations(_ context.Context, _, _ string, _ float64, _ bool) ([]sap.SAPBinAllocation, error) {
	return nil, nil
}
func (s *stubReturnSAPClient) ResolveDocumentSeries(_ context.Context, _, _ string, _ int) (*int, error) {
	return nil, nil
}
func (s *stubReturnSAPClient) ResolveInvoiceBaseLine(_ context.Context, _ int, _ string) (*int, error) {
	ln := s.baseLine
	return &ln, nil
}
func (s *stubReturnSAPClient) PostCreditMemo(_ context.Context, req *sap.SAPInvoiceRequest) (*sap.SAPInvoiceResponse, error) {
	s.postMemoCalls++
	s.lastMemoReq = req
	if s.failClosedOnce && s.postMemoCalls == 1 {
		return nil, errors.New("SAP API error (400): Base document is already closed [code -5002]")
	}
	return &sap.SAPInvoiceResponse{DocEntry: 9001, DocNum: 90010}, nil
}

func TestPostSalesReturn_DefersWhenOriginalInvoiceUnposted(t *testing.T) {
	origID := uuid.New()
	sapStub := &stubReturnSAPClient{}
	u := &UpstreamSync{
		cfg:          &config.Config{NembusDefaultCustomer: "C100", NembusDefaultWarehouse: "01"},
		sapClient:    sapStub,
		nembusClient: &stubReturnNembusClient{
			origDocEntry: 0,
			lines: []nembus.SalesReturnLine{
				{ProductSKU: "INV001", ProductName: "Item 1", Quantity: 1, UnitPrice: 10, RefundAmount: 10},
			},
		},
	}

	ret := &nembus.SalesReturn{
		ID:                    uuid.New(),
		ReturnNumber:          "RET-001",
		ReturnDate:            time.Now(),
		OriginalTransactionID: &origID,
		OriginalSAPDocEntry:   0,
		TotalRefundAmount:     10,
	}

	err := u.postSalesReturnToSAP(context.Background(), ret)
	if !errors.Is(err, errWaitingForOriginalInvoice) {
		t.Fatalf("expected errWaitingForOriginalInvoice, got %v", err)
	}
	if sapStub.postMemoCalls != 0 {
		t.Fatalf("expected 0 PostCreditMemo calls when original invoice is unposted, got %d", sapStub.postMemoCalls)
	}
}

func TestPostSalesReturn_LinksBaseEntryAndHandlesClosedInvoiceFallback(t *testing.T) {
	origID := uuid.New()
	sapStub := &stubReturnSAPClient{baseLine: 2, failClosedOnce: true}
	nembusStub := &stubReturnNembusClient{
		origDocEntry: 20057,
		lines: []nembus.SalesReturnLine{
			{ProductSKU: "INV001", ProductName: "Item 1", Quantity: 1, UnitPrice: 10, RefundAmount: 10},
		},
	}
	u := &UpstreamSync{
		cfg:          &config.Config{NembusDefaultCustomer: "C100", NembusDefaultWarehouse: "01"},
		sapClient:    sapStub,
		nembusClient: nembusStub,
	}

	ret := &nembus.SalesReturn{
		ID:                    uuid.New(),
		ReturnNumber:          "RET-002",
		ReturnDate:            time.Now(),
		OriginalTransactionID: &origID,
		OriginalSAPDocEntry:   20057,
		TotalRefundAmount:     10,
	}

	if err := u.postSalesReturnToSAP(context.Background(), ret); err != nil {
		t.Fatalf("expected closed-invoice fallback to succeed, got %v", err)
	}
	if sapStub.postMemoCalls != 2 {
		t.Fatalf("expected 2 PostCreditMemo calls (linked attempt + closed-invoice retry), got %d", sapStub.postMemoCalls)
	}
	if nembusStub.markedEntry != 9001 {
		t.Fatalf("expected return marked posted with DocEntry 9001, got %d", nembusStub.markedEntry)
	}
}

func TestApplyPaymentMethodAccount_Routing(t *testing.T) {
	ctx := context.Background()

	// 1. Cash -> SAPCashAccount
	u := &UpstreamSync{
		cfg: &config.Config{
			SAPCashAccount:         "1110101",
			SAPCardAccount:         "1110202",
			SAPBankTransferAccount: "1110303",
		},
	}
	cashReq := &sap.SAPPaymentRequest{}
	u.applyPaymentMethodAccount(ctx, cashReq, nembus.POSPayment{PaymentMethod: "cash"}, 50.0, "TXN-1", "2026-12-02")
	if cashReq.CashSum != 50.0 || cashReq.CashAccount != "1110101" {
		t.Fatalf("cash routing mismatch: sum=%.2f acct=%q", cashReq.CashSum, cashReq.CashAccount)
	}

	// 2. Card (mada) -> SAPCardAccount (TransferAccount mode when SAPCreditCardCode == 0)
	cardReq := &sap.SAPPaymentRequest{}
	u.applyPaymentMethodAccount(ctx, cardReq, nembus.POSPayment{PaymentMethod: "mada"}, 75.5, "TXN-2", "2026-12-02")
	if cardReq.TransferSum != 75.5 || cardReq.TransferAccount != "1110202" || len(cardReq.PaymentCreditCards) != 0 {
		t.Fatalf("card G/L routing mismatch: sum=%.2f acct=%q cards=%d", cardReq.TransferSum, cardReq.TransferAccount, len(cardReq.PaymentCreditCards))
	}

	// 3. Card (credit_card) -> PaymentCreditCards voucher mode when SAPCreditCardCode > 0
	u.cfg.SAPCreditCardCode = 3
	u.cfg.SAPPaymentMethodCode = 1
	ccReq := &sap.SAPPaymentRequest{}
	u.applyPaymentMethodAccount(ctx, ccReq, nembus.POSPayment{PaymentMethod: "credit_card"}, 120.0, "TXN-3", "2026-12-02")
	if len(ccReq.PaymentCreditCards) != 1 || ccReq.PaymentCreditCards[0].CreditCard != 3 || ccReq.PaymentCreditCards[0].CreditSum != 120.0 || ccReq.TransferSum != 0 {
		t.Fatalf("credit card voucher routing mismatch: %+v", ccReq)
	}

	// 4. Bank transfer -> SAPBankTransferAccount
	bankReq := &sap.SAPPaymentRequest{}
	u.applyPaymentMethodAccount(ctx, bankReq, nembus.POSPayment{PaymentMethod: "bank_transfer"}, 200.0, "TXN-4", "2026-12-02")
	if bankReq.TransferSum != 200.0 || bankReq.TransferAccount != "1110303" {
		t.Fatalf("bank transfer routing mismatch: sum=%.2f acct=%q", bankReq.TransferSum, bankReq.TransferAccount)
	}
}

type stubDupRefNembusClient struct {
	NembusClient
	lines       []nembus.POSTransactionLine
	payments    []nembus.POSPayment
	markedEntry int
	markedNum   int
}

func (s *stubDupRefNembusClient) FetchTransactionLines(_ context.Context, _ uuid.UUID) ([]nembus.POSTransactionLine, error) {
	return s.lines, nil
}
func (s *stubDupRefNembusClient) FetchTransactionPayments(_ context.Context, _ uuid.UUID) ([]nembus.POSPayment, error) {
	return s.payments, nil
}
func (s *stubDupRefNembusClient) MarkTransactionPostedToSAP(_ context.Context, _ uuid.UUID, docEntry, docNum int) error {
	s.markedEntry = docEntry
	s.markedNum = docNum
	return nil
}

type stubDupRefSAPClient struct {
	SAPClient
	existing     *sap.ExistingSAPInvoice
	paymentCalls int
}

func (s *stubDupRefSAPClient) ResolveWarehouseBinAllocations(_ context.Context, _, _ string, _ float64, _ bool) ([]sap.SAPBinAllocation, error) {
	return nil, nil
}
func (s *stubDupRefSAPClient) ResolveDocumentSeries(_ context.Context, _, _ string, _ int) (*int, error) {
	return nil, nil
}
func (s *stubDupRefSAPClient) PostInvoice(_ context.Context, _ *sap.SAPInvoiceRequest) (*sap.SAPInvoiceResponse, error) {
	return nil, errors.New("SAP API error (400): 10001467 - There is already a record with duplicated customer/vendor reference number. [code -5002]")
}
func (s *stubDupRefSAPClient) FindInvoiceByNumAtCard(_ context.Context, _ string) (*sap.ExistingSAPInvoice, error) {
	return s.existing, nil
}
func (s *stubDupRefSAPClient) PostIncomingPayment(_ context.Context, _ *sap.SAPPaymentRequest) (*sap.SAPPaymentResponse, error) {
	s.paymentCalls++
	return &sap.SAPPaymentResponse{DocEntry: 5555}, nil
}

func TestPostTransaction_DuplicateRef10001467_RecoversAndRespectsPaidState(t *testing.T) {
	tx := &nembus.POSTransaction{
		ID:                uuid.New(),
		TransactionNumber: "TXN-ORD-TERM01-20261202-6471C5AF",
		TransactionDate:   time.Now(),
		TotalAmount:       100,
		AmountPaid:        100,
	}
	lines := []nembus.POSTransactionLine{{ProductSKU: "INV001", ProductName: "Item", Quantity: 1, UnitPrice: 100, LineTotal: 100}}
	payments := []nembus.POSPayment{{PaymentMethod: "cash", Amount: 100}}

	// Case 1: Existing SAP invoice is already paid/closed -> must NOT double-pay, must mark synced on Cloud.
	nembusPaid := &stubDupRefNembusClient{lines: lines, payments: payments}
	sapPaid := &stubDupRefSAPClient{existing: &sap.ExistingSAPInvoice{DocEntry: 20060, DocNum: 2600052, DocTotal: 100, PaidToDate: 100, DocStatus: "C"}}
	u1 := &UpstreamSync{
		cfg:          &config.Config{NembusDefaultCustomer: "C100", NembusDefaultWarehouse: "01", SAPCashAccount: "1110101"},
		sapClient:    sapPaid,
		nembusClient: nembusPaid,
	}
	if err := u1.postTransactionToSAP(context.Background(), tx, stockHoldPolicy{}); err != nil {
		t.Fatalf("expected paid duplicate ref recovery to succeed, got %v", err)
	}
	if sapPaid.paymentCalls != 0 {
		t.Fatalf("expected 0 payment calls for already-paid duplicate invoice, got %d", sapPaid.paymentCalls)
	}
	if nembusPaid.markedEntry != 20060 || nembusPaid.markedNum != 2600052 {
		t.Fatalf("expected Cloud marked synced (20060/2600052), got (%d/%d)", nembusPaid.markedEntry, nembusPaid.markedNum)
	}

	// Case 2: Existing SAP invoice is open & unpaid (PaidToDate == 0, DocStatus == "O") -> post payment & mark synced.
	nembusOpen := &stubDupRefNembusClient{lines: lines, payments: payments}
	sapOpen := &stubDupRefSAPClient{existing: &sap.ExistingSAPInvoice{DocEntry: 20061, DocNum: 2600053, DocTotal: 100, PaidToDate: 0, DocStatus: "O"}}
	u2 := &UpstreamSync{
		cfg:          &config.Config{NembusDefaultCustomer: "C100", NembusDefaultWarehouse: "01", SAPCashAccount: "1110101"},
		sapClient:    sapOpen,
		nembusClient: nembusOpen,
	}
	if err := u2.postTransactionToSAP(context.Background(), tx, stockHoldPolicy{}); err != nil {
		t.Fatalf("expected unpaid duplicate ref recovery to succeed, got %v", err)
	}
	if sapOpen.paymentCalls != 1 {
		t.Fatalf("expected 1 payment call for open unpaid duplicate invoice, got %d", sapOpen.paymentCalls)
	}
	if nembusOpen.markedEntry != 20061 {
		t.Fatalf("expected Cloud marked synced (20061), got %d", nembusOpen.markedEntry)
	}
}

func TestFormatPOSInvoiceComments(t *testing.T) {
	sessID := uuid.MustParse("9012e247-cc4c-4a1f-a91c-d419297391f6")

	withNames := formatPOSInvoiceComments(nembus.POSTransaction{
		TransactionNumber: "TXN-ORD-TERM01-20261203-18D71A1D",
		CashierSessionID:  sessID,
		SessionNumber:     "SES-TERM01-20261201-280A86",
		CashierID:         1,
		CashierName:       "Ahmed Ali",
	})
	wantWithNames := "Nembus POS Tx: TXN-ORD-TERM01-20261203-18D71A1D | Shift: SES-TERM01-20261201-280A86 | Cashier: Ahmed Ali (ID: 1)"
	if withNames != wantWithNames {
		t.Fatalf("got %q; want %q", withNames, wantWithNames)
	}

	fallback := formatPOSInvoiceComments(nembus.POSTransaction{
		TransactionNumber: "TXN-ORD-TERM01-20261203-18D71A1D",
		CashierSessionID:  sessID,
		CashierID:         1,
	})
	wantFallback := "Nembus POS Tx: TXN-ORD-TERM01-20261203-18D71A1D | Shift: 9012e247-cc4c-4a1f-a91c-d419297391f6 | Cashier: 1"
	if fallback != wantFallback {
		t.Fatalf("got %q; want %q", fallback, wantFallback)
	}
}
