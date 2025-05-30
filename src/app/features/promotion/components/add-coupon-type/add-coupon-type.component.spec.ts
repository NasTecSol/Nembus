import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AddCouponTypeComponent } from './add-coupon-type.component';

describe('AddCouponTypeComponent', () => {
  let component: AddCouponTypeComponent;
  let fixture: ComponentFixture<AddCouponTypeComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AddCouponTypeComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AddCouponTypeComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
