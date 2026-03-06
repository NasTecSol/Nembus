import { CommonModule } from "@angular/common";
import { Component, EventEmitter, OnInit, Output } from "@angular/core";
import { FormsModule } from "@angular/forms";
import { TranslateModule } from "@ngx-translate/core";
import { AddProductService } from "../../../../../../core/services/add-product.service";
import { ToastyService } from "../../../../../../core/services/toasty.service";

interface PackagingConversion {
  unitType: string;
  value: number | null;
}

@Component({
  selector: "app-packaging",
  standalone: true,
  imports: [CommonModule, FormsModule, TranslateModule],
  templateUrl: "./packaging.component.html",
  styleUrl: "./packaging.component.scss",
})
export class PackagingComponent implements OnInit {
  @Output() stepComplete = new EventEmitter<void>();

  baseUnit = "-";
  packagingConversions: PackagingConversion[] = [{ unitType: "", value: null }];

  constructor(
    private addProductService: AddProductService,
    private toasty: ToastyService
  ) {}

  ngOnInit(): void {
    this.baseUnit = (this.addProductService.getBaseUnit() || "-").trim() || "-";
  }

  addConversion(): void {
    this.packagingConversions.push({
      unitType: "",
      value: null,
    });
  }

  removeConversion(index: number): void {
    if (this.packagingConversions.length > 1) {
      this.packagingConversions.splice(index, 1);
    }
  }

  onSubmit(event?: Event): void {
    event?.preventDefault();

    const normalized = this.packagingConversions.map((conversion) => ({
      unitType: (conversion.unitType || "").trim(),
      value: conversion.value,
    }));

    const hasInvalid = normalized.some(
      (conversion) => !conversion.unitType || conversion.value == null || conversion.value <= 0
    );

    if (hasInvalid) {
      this.toasty.error("Please complete all packaging conversion rows.");
      return;
    }

    this.addProductService.setField("packaging_conversions", normalized);
    this.toasty.success("Packaging saved successfully");
    this.stepComplete.emit();
  }
}
