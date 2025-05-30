import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AddDiscountOfferComponent } from './add-discount-offer.component';

describe('AddDiscountOfferComponent', () => {
  let component: AddDiscountOfferComponent;
  let fixture: ComponentFixture<AddDiscountOfferComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddDiscountOfferComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AddDiscountOfferComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
