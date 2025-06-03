import { Location } from '@angular/common';
import { Component } from '@angular/core';
import { Router } from '@angular/router';

@Component({
  selector: 'app-add-coupon-type',
  imports: [],
  templateUrl: './add-coupon-type.component.html',
})
export class AddCouponTypeComponent {
constructor(private location:Location,private router:Router){}
    goBack() {
    this.location.back();
  }
  submit(){
    this.router.navigate(['/promotions'])
  }
}
