// starter.component.ts
import { Component, ViewChild, OnInit } from "@angular/core";
import {
  NgApexchartsModule,
  ChartComponent,
  ApexAxisChartSeries,
  ApexXAxis,
  ApexDataLabels,
  ApexTitleSubtitle,
  ApexStroke,
  ApexGrid,
} from "ng-apexcharts";
import {
  ApexNonAxisChartSeries,
  ApexResponsive,
  ApexChart,
  ApexLegend,
} from "ng-apexcharts";

export interface DonutChartOptions {
  series: ApexNonAxisChartSeries;
  chart: ApexChart;
  labels: string[];
  colors: string[];
  responsive: ApexResponsive[];
  legend?: ApexLegend;
}
export type LineChartOptions = {
  series: ApexAxisChartSeries;
  chart: ApexChart;
  xaxis: ApexXAxis;
  dataLabels: ApexDataLabels;
  grid: ApexGrid;
  stroke: ApexStroke;
  title: ApexTitleSubtitle;
};

@Component({
  selector: "app-starter",
  standalone: true,
  imports: [NgApexchartsModule],
  templateUrl: "./starter.component.html",
})

export class StarterComponent implements OnInit {
  @ViewChild("chart", { static: true }) chart!: ChartComponent;
 

  // ✅ exact type — no “maybe-undefined” properties
  public donutChartOptioins: DonutChartOptions = {
    series: [13, 43, 22],
    chart: { type: "donut" },
    labels: ["Branch 1", "Branch 2", "Branch 3"],
    colors: ["#F79009", "#335C67", "#06AED4"],

    responsive: [
      {
        breakpoint: 480,
        options: {
          chart: { width: 200 },
          legend: { position: "top" },
        },
      },
    ],
  };

  public lineChartOptions: LineChartOptions = {
      series: [
        {
          name: "Desktops",
          data: [10, 41, 35, 51, 49, 62, 69, 91, 148]
        }
      ],
      chart: {
        height: 350,
        type: "line",
        zoom: {
          enabled: false
        }
      },
      dataLabels: {
        enabled: false
      },
      stroke: {
        curve: "straight"
      },
      title: {
        text: "Product Trends by Month",
        align: "left"
      },
      grid: {
        row: {
          colors: ["#f3f3f3", "transparent"], // takes an array which will be repeated on columns
          opacity: 0.5
        }
      },
      xaxis: {
        categories: [
          "Jan",
          "Feb",
          "Mar",
          "Apr",
          "May",
          "Jun",
          "Jul",
          "Aug",
          "Sep"
        ]
      }
    };
  

  ngOnInit(): void {
    // run-time updates (optional)
  }
}
