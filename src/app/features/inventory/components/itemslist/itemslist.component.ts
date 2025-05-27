import { CommonModule } from "@angular/common";
import { Component } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { Router } from "@angular/router";
import { TranslateModule } from "@ngx-translate/core";

@Component({
  selector: "app-itemslist",
  standalone: true,
  imports: [CommonModule, FormsModule,TranslateModule],
  templateUrl: "./itemslist.component.html",
})
export class ItemslistComponent {
  public products: any[] = [
    {
      id: 1,
      name: "Organic Apple",
      price: 1.99,
      image: "/images/products/image-1.png",
      categoryId: 2,
    },
    {
      id: 2,
      name: "Gourmet Cheese",
      price: 7.49,
      image: "/images/products/image-2.png",
      categoryId: 5,
    },
    {
      id: 3,
      name: "Whole Wheat Bread",
      price: 2.49,
      image: "/images/products/image-3.png",
      categoryId: 4,
    },
    {
      id: 4,
      name: "Organic Honey",
      price: 5.99,
      image: "/images/products/image-4.png",
      categoryId: 8,
    },
    {
      id: 5,
      name: "Fresh Strawberries",
      price: 3.99,
      image: "/images/products/image-5.png",
      categoryId: 2,
    },
    {
      id: 6,
      name: "Almond Butter",
      price: 8.49,
      image: "/images/products/image-6.png",
      categoryId: 12,
    },
    {
      id: 7,
      name: "Herbal Tea Mix",
      price: 4.99,
      image: "/images/products/image-7.png",
      categoryId: 9,
    },
    {
      id: 8,
      name: "Dark Chocolate",
      price: 6.99,
      image: "/images/products/image-8.png",
      categoryId: 6,
    },
    {
      id: 9,
      name: "Extra Virgin Olive Oil",
      price: 10.99,
      image: "/images/products/image-9.png",
      categoryId: 10,
    },
    {
      id: 10,
      name: "Fresh Blueberries",
      price: 4.49,
      image: "/images/products/image-10.png",
      categoryId: 2,
    },
    {
      id: 11,
      name: "Organic Spinach",
      price: 2.99,
      image: "/images/products/image-11.png",
      categoryId: 3,
    },
    {
      id: 12,
      name: "Cinnamon Sticks",
      price: 3.49,
      image: "/images/products/image-12.png",
      categoryId: 11,
    },
    {
      id: 13,
      name: "Quinoa Pack",
      price: 7.99,
      image: "/images/products/image-13.png",
      categoryId: 7,
    },
    {
      id: 14,
      name: "Avocado",
      price: 2.79,
      image: "/images/products/image-14.png",
      categoryId: 2,
    },
  ];

  public categories: any[] = [
    { id: 1, name: "All", image: "/images/products/image-1.png" },
    { id: 2, name: "Fruits", image: "/images/products/image-5.png" },
    { id: 3, name: "Vegetables", image: "/images/products/image-11.png" },
    { id: 4, name: "Bakery", image: "/images/products/image-3.png" },
    { id: 5, name: "Dairy & Eggs", image: "/images/products/image-2.png" },
    { id: 6, name: "Sweet", image: "/images/products/image-8.png" },
    { id: 7, name: "Healthy", image: "/images/products/image-13.png" },
    { id: 8, name: "Honey", image: "/images/products/image-4.png" },
    { id: 9, name: "Coffee", image: "/images/products/image-7.png" },
    { id: 10, name: "Oil", image: "/images/products/image-9.png" },
    { id: 11, name: "Spices", image: "/images/products/image-12.png" },
    { id: 12, name: "Butter", image: "/images/products/image-6.png" },
  ];


  public bills: any[] = [
    {
      billNo: "INV-1001",
      amount: 2500,
      user: "Ali Khan",
      paymentMethod: "Cash",
      dateTime: "2025-05-21 10:30 AM",
      description: "Payment for grocery ",
    },
    {
      billNo: "INV-1002",
      amount: 1800,
      user: "Sara Raza",
      paymentMethod: "Credit Card",
      dateTime: "2025-05-20 03:45 PM",
      description: "Monthly subscription",
    },
    {
      billNo: "INV-1003",
      amount: 3200,
      user: "Ahmed Malik",
      paymentMethod: "Bank Transfer",
      dateTime: "2025-05-19 11:00 AM",
      description: "Electronics purchase",
    },
    {
      billNo: "INV-1004",
      amount: 975,
      user: "Hina Iqbal",
      paymentMethod: "Cash",
      dateTime: "2025-05-18 09:15 AM",
      description: "Stationery order",
    },
    {
      billNo: "INV-1005",
      amount: 4500,
      user: "Usman Sheikh",
      paymentMethod: "Debit Card",
      dateTime: "2025-05-17 01:20 PM",
      description: "Furniture advance",
    },
    {
      billNo: "INV-1006",
      amount: 2100,
      user: "Nadia Farooq",
      paymentMethod: "UPI",
      dateTime: "2025-05-16 04:50 PM",
      description: "Online course",
    },
    {
      billNo: "INV-1007",
      amount: 1600,
      user: "Bilal Zahid",
      paymentMethod: "Credit Card",
      dateTime: "2025-05-15 10:10 AM",
      description: "Mobile repair",
    },
    {
      billNo: "INV-1008",
      amount: 3050,
      user: "Zara Ali",
      paymentMethod: "Cash",
      dateTime: "2025-05-14 02:00 PM",
      description: "Fashion items",
    },
    {
      billNo: "INV-1009",
      amount: 870,
      user: "Danish Hussain",
      paymentMethod: "Bank Transfer",
      dateTime: "2025-05-13 12:45 PM",
      description: "Book purchase",
    },
    {
      billNo: "INV-1010",
      amount: 2200,
      user: "Sana Rafiq",
      paymentMethod: "Debit Card",
      dateTime: "2025-05-12 05:30 PM",
      description: "Utility bill",
    },
  ];

  public  items = [
  {
    name: 'Dairy Milk',
    quantity: 3,
    price: 222,
    avatar: 'https://i.pravatar.cc/300?img=1'
  },
  {
    name: 'KitKat',
    quantity: 2,
    price: 180,
    avatar: 'https://i.pravatar.cc/300?img=2'
  },
  {
    name: 'Snickers',
    quantity: 1,
    price: 150,
    avatar: 'https://i.pravatar.cc/300?img=3'
  }
];

constructor(private router:Router){}
  public activeTab: "items" | "bills" = "items";
  public selectedCategory: any = this.categories[0]; // Default to 'All'
  public filteredProducts: any[] = this.products;
  public selectedBill: any = this.bills[0];
  selectCategory(cat: any) {
    this.selectedCategory = cat;

    if (cat.name === "All") {
      this.filteredProducts = this.products;
    } else {
      this.filteredProducts = this.products.filter(
        (p) => p.categoryId === cat.id
      );
    }
  }

  setActiveTab(tab: "items" | "bills") {
    this.activeTab = tab;
  }

  selectUser(bill: any) {
    this.selectedBill = bill;
  }
  addProduct(){
    this.router.navigate(['/inventory/add-product'])
  }
}
