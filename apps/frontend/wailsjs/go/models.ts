export namespace geidea {
	
	export class AutoDetectAttempt {
	    port: string;
	    baud_rate: number;
	    error?: string;
	
	    static createFrom(source: any = {}) {
	        return new AutoDetectAttempt(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.baud_rate = source["baud_rate"];
	        this.error = source["error"];
	    }
	}
	export class SerialPortInfo {
	    port: string;
	    device_name?: string;
	    label: string;
	    is_usb: boolean;
	
	    static createFrom(source: any = {}) {
	        return new SerialPortInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.port = source["port"];
	        this.device_name = source["device_name"];
	        this.label = source["label"];
	        this.is_usb = source["is_usb"];
	    }
	}
	export class AutoDetectResult {
	    found: boolean;
	    serial_port?: string;
	    baud_rate?: number;
	    terminal_id?: string;
	    merchant_id?: string;
	    merchant_info?: string;
	    message: string;
	    ports_scanned?: SerialPortInfo[];
	    attempts?: AutoDetectAttempt[];
	
	    static createFrom(source: any = {}) {
	        return new AutoDetectResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.found = source["found"];
	        this.serial_port = source["serial_port"];
	        this.baud_rate = source["baud_rate"];
	        this.terminal_id = source["terminal_id"];
	        this.merchant_id = source["merchant_id"];
	        this.merchant_info = source["merchant_info"];
	        this.message = source["message"];
	        this.ports_scanned = this.convertValues(source["ports_scanned"], SerialPortInfo);
	        this.attempts = this.convertValues(source["attempts"], AutoDetectAttempt);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class ConnectionCheckResult {
	    ok: boolean;
	    message: string;
	    terminal_id?: string;
	    merchant_id?: string;
	    merchant_info?: string;
	
	    static createFrom(source: any = {}) {
	        return new ConnectionCheckResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.ok = source["ok"];
	        this.message = source["message"];
	        this.terminal_id = source["terminal_id"];
	        this.merchant_id = source["merchant_id"];
	        this.merchant_info = source["merchant_info"];
	    }
	}
	export class PurchaseRequest {
	    amount: number;
	    cashback_amount?: number;
	    invoice_number: string;
	
	    static createFrom(source: any = {}) {
	        return new PurchaseRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.amount = source["amount"];
	        this.cashback_amount = source["cashback_amount"];
	        this.invoice_number = source["invoice_number"];
	    }
	}
	export class SchemeTotal {
	    scheme_code: string;
	    scheme_name: string;
	    bank_id: string;
	    count: number;
	    amount: number;
	
	    static createFrom(source: any = {}) {
	        return new SchemeTotal(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.scheme_code = source["scheme_code"];
	        this.scheme_name = source["scheme_name"];
	        this.bank_id = source["bank_id"];
	        this.count = source["count"];
	        this.amount = source["amount"];
	    }
	}
	export class ReconciliationResult {
	    success: boolean;
	    response_code: string;
	    stan: string;
	    terminal_id: string;
	    merchant_id: string;
	    // Go type: time
	    date_time: any;
	    terminal_totals: SchemeTotal[];
	    host_totals: SchemeTotal[];
	    raw_hex_response?: string;
	
	    static createFrom(source: any = {}) {
	        return new ReconciliationResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.response_code = source["response_code"];
	        this.stan = source["stan"];
	        this.terminal_id = source["terminal_id"];
	        this.merchant_id = source["merchant_id"];
	        this.date_time = this.convertValues(source["date_time"], null);
	        this.terminal_totals = this.convertValues(source["terminal_totals"], SchemeTotal);
	        this.host_totals = this.convertValues(source["host_totals"], SchemeTotal);
	        this.raw_hex_response = source["raw_hex_response"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class RefundRequest {
	    amount: number;
	    invoice_number: string;
	    rrn: string;
	    masked_card_number?: string;
	
	    static createFrom(source: any = {}) {
	        return new RefundRequest(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.amount = source["amount"];
	        this.invoice_number = source["invoice_number"];
	        this.rrn = source["rrn"];
	        this.masked_card_number = source["masked_card_number"];
	    }
	}
	
	
	export class TerminalConfig {
	    enabled?: boolean;
	    mode: string;
	    ip?: string;
	    port?: string;
	    serial_port?: string;
	    baud_rate?: number;
	    timeout_seconds?: number;
	
	    static createFrom(source: any = {}) {
	        return new TerminalConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.enabled = source["enabled"];
	        this.mode = source["mode"];
	        this.ip = source["ip"];
	        this.port = source["port"];
	        this.serial_port = source["serial_port"];
	        this.baud_rate = source["baud_rate"];
	        this.timeout_seconds = source["timeout_seconds"];
	    }
	}
	export class TransactionResult {
	    success: boolean;
	    response_code: string;
	    response_message_en: string;
	    response_message_ar: string;
	    card_number: string;
	    card_scheme: string;
	    card_scheme_code: string;
	    amount: number;
	    cashback_amount: number;
	    stan: string;
	    // Go type: time
	    date_time: any;
	    expiry_date: string;
	    rrn: string;
	    auth_code: string;
	    terminal_id: string;
	    merchant_id: string;
	    ecr_number: string;
	    bank_id: string;
	    mcc: string;
	    card_entry_mode: string;
	    aid: string;
	    tvr: string;
	    tsi: string;
	    cvr: string;
	    cryptogram: string;
	    raw_hex_response?: string;
	
	    static createFrom(source: any = {}) {
	        return new TransactionResult(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.success = source["success"];
	        this.response_code = source["response_code"];
	        this.response_message_en = source["response_message_en"];
	        this.response_message_ar = source["response_message_ar"];
	        this.card_number = source["card_number"];
	        this.card_scheme = source["card_scheme"];
	        this.card_scheme_code = source["card_scheme_code"];
	        this.amount = source["amount"];
	        this.cashback_amount = source["cashback_amount"];
	        this.stan = source["stan"];
	        this.date_time = this.convertValues(source["date_time"], null);
	        this.expiry_date = source["expiry_date"];
	        this.rrn = source["rrn"];
	        this.auth_code = source["auth_code"];
	        this.terminal_id = source["terminal_id"];
	        this.merchant_id = source["merchant_id"];
	        this.ecr_number = source["ecr_number"];
	        this.bank_id = source["bank_id"];
	        this.mcc = source["mcc"];
	        this.card_entry_mode = source["card_entry_mode"];
	        this.aid = source["aid"];
	        this.tvr = source["tvr"];
	        this.tsi = source["tsi"];
	        this.cvr = source["cvr"];
	        this.cryptogram = source["cryptogram"];
	        this.raw_hex_response = source["raw_hex_response"];
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace printing {
	
	export class MadaReceiptData {
	    is_customer_copy: boolean;
	    merchant_name_ar: string;
	    merchant_name_en: string;
	    address_ar: string;
	    address_en: string;
	    phone: string;
	    date_time: string;
	    bank_id: string;
	    terminal_id: string;
	    merchant_id: string;
	    mcc: string;
	    stan: string;
	    rrn: string;
	    scheme_name: string;
	    tx_type_en: string;
	    tx_type_ar: string;
	    masked_card: string;
	    expiry_date: string;
	    amount: number;
	    cashback_amount: number;
	    status_en: string;
	    status_ar: string;
	    approval_code: string;
	    verification_en: string;
	    verification_ar: string;
	    card_entry_mode: string;
	    aid: string;
	    tvr: string;
	    tsi: string;
	    cryptogram: string;
	
	    static createFrom(source: any = {}) {
	        return new MadaReceiptData(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.is_customer_copy = source["is_customer_copy"];
	        this.merchant_name_ar = source["merchant_name_ar"];
	        this.merchant_name_en = source["merchant_name_en"];
	        this.address_ar = source["address_ar"];
	        this.address_en = source["address_en"];
	        this.phone = source["phone"];
	        this.date_time = source["date_time"];
	        this.bank_id = source["bank_id"];
	        this.terminal_id = source["terminal_id"];
	        this.merchant_id = source["merchant_id"];
	        this.mcc = source["mcc"];
	        this.stan = source["stan"];
	        this.rrn = source["rrn"];
	        this.scheme_name = source["scheme_name"];
	        this.tx_type_en = source["tx_type_en"];
	        this.tx_type_ar = source["tx_type_ar"];
	        this.masked_card = source["masked_card"];
	        this.expiry_date = source["expiry_date"];
	        this.amount = source["amount"];
	        this.cashback_amount = source["cashback_amount"];
	        this.status_en = source["status_en"];
	        this.status_ar = source["status_ar"];
	        this.approval_code = source["approval_code"];
	        this.verification_en = source["verification_en"];
	        this.verification_ar = source["verification_ar"];
	        this.card_entry_mode = source["card_entry_mode"];
	        this.aid = source["aid"];
	        this.tvr = source["tvr"];
	        this.tsi = source["tsi"];
	        this.cryptogram = source["cryptogram"];
	    }
	}
	export class PrinterConfig {
	    mode: string;
	    printer_name: string;
	    serial_port: string;
	    network_ip: string;
	    network_port: string;
	
	    static createFrom(source: any = {}) {
	        return new PrinterConfig(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.mode = source["mode"];
	        this.printer_name = source["printer_name"];
	        this.serial_port = source["serial_port"];
	        this.network_ip = source["network_ip"];
	        this.network_port = source["network_port"];
	    }
	}

}

export namespace sync {
	
	export class QuarantinedOutboxItem {
	    id: number;
	    entity_type: string;
	    entity_id: string;
	    action: string;
	    last_error: string;
	    error_class: string;
	    retry_count: number;
	    // Go type: time
	    created_at: any;
	    // Go type: time
	    quarantined_at?: any;
	
	    static createFrom(source: any = {}) {
	        return new QuarantinedOutboxItem(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.entity_type = source["entity_type"];
	        this.entity_id = source["entity_id"];
	        this.action = source["action"];
	        this.last_error = source["last_error"];
	        this.error_class = source["error_class"];
	        this.retry_count = source["retry_count"];
	        this.created_at = this.convertValues(source["created_at"], null);
	        this.quarantined_at = this.convertValues(source["quarantined_at"], null);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}
	export class SyncQueueStatus {
	    pending_count: number;
	    quarantined_count: number;
	    quarantined_items: QuarantinedOutboxItem[];
	
	    static createFrom(source: any = {}) {
	        return new SyncQueueStatus(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.pending_count = source["pending_count"];
	        this.quarantined_count = source["quarantined_count"];
	        this.quarantined_items = this.convertValues(source["quarantined_items"], QuarantinedOutboxItem);
	    }
	
		convertValues(a: any, classs: any, asMap: boolean = false): any {
		    if (!a) {
		        return a;
		    }
		    if (a.slice && a.map) {
		        return (a as any[]).map(elem => this.convertValues(elem, classs));
		    } else if ("object" === typeof a) {
		        if (asMap) {
		            for (const key of Object.keys(a)) {
		                a[key] = new classs(a[key]);
		            }
		            return a;
		        }
		        return new classs(a);
		    }
		    return a;
		}
	}

}

export namespace updater {
	
	export class UpdateInfo {
	    hasUpdate: boolean;
	    currentVersion: string;
	    latestVersion: string;
	    releaseNotes: string;
	    downloadUrl: string;
	    releaseId: number;
	    fileName: string;
	    fileSizeBytes: number;
	    checksumSha256: string;
	    isMandatory: boolean;
	    minSupportedVersion: string;
	
	    static createFrom(source: any = {}) {
	        return new UpdateInfo(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.hasUpdate = source["hasUpdate"];
	        this.currentVersion = source["currentVersion"];
	        this.latestVersion = source["latestVersion"];
	        this.releaseNotes = source["releaseNotes"];
	        this.downloadUrl = source["downloadUrl"];
	        this.releaseId = source["releaseId"];
	        this.fileName = source["fileName"];
	        this.fileSizeBytes = source["fileSizeBytes"];
	        this.checksumSha256 = source["checksumSha256"];
	        this.isMandatory = source["isMandatory"];
	        this.minSupportedVersion = source["minSupportedVersion"];
	    }
	}

}

