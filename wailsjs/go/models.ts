export namespace updater {
	
	export class UpdateInfo {
	    hasUpdate: boolean;
	    currentVersion: string;
	    latestVersion: string;
	    releaseNotes: string;
	    downloadUrl: string;
	    releaseId?: number;
	    fileName?: string;
	    fileSizeBytes?: number;
	    checksumSha256: string;
	    isMandatory: boolean;
	    minSupportedVersion?: string;
	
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

