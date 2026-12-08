import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

@Injectable({
  providedIn: 'root'
})
export class UserSelectionService {

  private selectedUserIdSubject = new BehaviorSubject<number | null>(null);

  selectedUserId$ = this.selectedUserIdSubject.asObservable();

  setSelectedUser(id: number | null): void {
     console.log('Setting selected user:', id);
    this.selectedUserIdSubject.next(id);
  }
}