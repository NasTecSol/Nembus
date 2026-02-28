import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root',
})
export class BarcodeService {
  private barcodeSubject = new BehaviorSubject<string>('');
  public barcode$ = this.barcodeSubject.asObservable();

  // Update barcode value
  setBarcode(value: string) {
    this.barcodeSubject.next(value);
  }
}
