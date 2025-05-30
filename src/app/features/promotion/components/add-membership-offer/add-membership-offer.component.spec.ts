import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AddMembershipOfferComponent } from './add-membership-offer.component';

describe('AddMembershipOfferComponent', () => {
  let component: AddMembershipOfferComponent;
  let fixture: ComponentFixture<AddMembershipOfferComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddMembershipOfferComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AddMembershipOfferComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
