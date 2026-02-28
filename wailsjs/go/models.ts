export namespace models {
	
	export class BioFormat {
	    FormatID: number;
	    FormatOwner: number;
	
	    static createFrom(source: any = {}) {
	        return new BioFormat(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.FormatID = source["FormatID"];
	        this.FormatOwner = source["FormatOwner"];
	    }
	}
	export class BioHeader {
	    Encryption: number;
	    Factor: number;
	    Format: BioFormat;
	    Purpose: number;
	    Quality: number;
	    Type: number;
	
	    static createFrom(source: any = {}) {
	        return new BioHeader(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Encryption = source["Encryption"];
	        this.Factor = source["Factor"];
	        this.Format = this.convertValues(source["Format"], BioFormat);
	        this.Purpose = source["Purpose"];
	        this.Quality = source["Quality"];
	        this.Type = source["Type"];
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
	export class Biometric {
	    Data: string;
	    Header: BioHeader;
	    Version: number;
	
	    static createFrom(source: any = {}) {
	        return new Biometric(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.Data = source["Data"];
	        this.Header = this.convertValues(source["Header"], BioHeader);
	        this.Version = source["Version"];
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
	export class PhoneNumber {
	    countryCode: string;
	    number: string;
	
	    static createFrom(source: any = {}) {
	        return new PhoneNumber(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.countryCode = source["countryCode"];
	        this.number = source["number"];
	    }
	}
	export class Response {
	    statusCode: number;
	    message: string;
	    data: any;
	
	    static createFrom(source: any = {}) {
	        return new Response(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.statusCode = source["statusCode"];
	        this.message = source["message"];
	        this.data = source["data"];
	    }
	}
	export class User {
	    id: number[];
	    firstName: string;
	    surname: string;
	    email: string;
	    phoneNumber: PhoneNumber;
	    loginId: string;
	    password: string;
	    address: string;
	    address2: string;
	    city: string;
	    state: string;
	    zip: string;
	    authorizationCardNumber: string;
	    pinForPOS: string;
	    cashDrawer: string;
	    biometrics: Biometric[];
	    userType?: string;
	    accessLevel?: string;
	    accessPermission: Record<string, any>;
	    shiftInfo: Record<string, any>;
	    employmentInfo: Record<string, any>;
	    // Go type: time
	    createdAt: any;
	
	    static createFrom(source: any = {}) {
	        return new User(source);
	    }
	
	    constructor(source: any = {}) {
	        if ('string' === typeof source) source = JSON.parse(source);
	        this.id = source["id"];
	        this.firstName = source["firstName"];
	        this.surname = source["surname"];
	        this.email = source["email"];
	        this.phoneNumber = this.convertValues(source["phoneNumber"], PhoneNumber);
	        this.loginId = source["loginId"];
	        this.password = source["password"];
	        this.address = source["address"];
	        this.address2 = source["address2"];
	        this.city = source["city"];
	        this.state = source["state"];
	        this.zip = source["zip"];
	        this.authorizationCardNumber = source["authorizationCardNumber"];
	        this.pinForPOS = source["pinForPOS"];
	        this.cashDrawer = source["cashDrawer"];
	        this.biometrics = this.convertValues(source["biometrics"], Biometric);
	        this.userType = source["userType"];
	        this.accessLevel = source["accessLevel"];
	        this.accessPermission = source["accessPermission"];
	        this.shiftInfo = source["shiftInfo"];
	        this.employmentInfo = source["employmentInfo"];
	        this.createdAt = this.convertValues(source["createdAt"], null);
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

