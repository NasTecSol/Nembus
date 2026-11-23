import { Component, computed, input } from '@angular/core';
import {
  NgApexchartsModule,
  ApexAxisChartSeries,
  ApexNonAxisChartSeries,
  ApexChart,
  ApexPlotOptions,
  ApexXAxis,
  ApexTooltip,
  ApexYAxis,
} from 'ng-apexcharts';
import { ChartData } from './zatca-dashboard.models';

@Component({
  selector: 'app-compliance-chart',
  standalone: true,
  imports: [NgApexchartsModule],
  template: ` <article class="chart-panel" [attr.aria-label]="data().title">
    <header>
      <h3>{{ data().title }}</h3>
      <p>{{ data().subtitle }}</p>
    </header>
    @if (hasData()) {
      <div class="plot" aria-hidden="true">
        <apx-chart
          [chart]="chart()"
          [series]="series()"
          [labels]="data().categories"
          [colors]="data().colors"
          [xaxis]="xaxis()"
          [yaxis]="yaxis"
          [plotOptions]="plotOptions()"
          [tooltip]="tooltip()"
          [legend]="{
            position: 'bottom',
            fontSize: '12px',
            labels: { colors: dark() ? '#cbd5e1' : '#526078' },
          }"
          [stroke]="{ curve: 'smooth', width: data().type === 'line' ? 3 : 0 }"
          [dataLabels]="{ enabled: false }"
          [grid]="{
            borderColor: dark() ? '#334155' : '#e8edf3',
            strokeDashArray: 4,
          }"
          [theme]="{ mode: dark() ? 'dark' : 'light' }"
          [responsive]="[
            {
              breakpoint: 560,
              options: {
                chart: { height: 260 },
                legend: { position: 'bottom' },
              },
            },
          ]"
        />
      </div>
      <details>
        <summary>View chart data</summary>
        <div class="data-scroll">
          <table>
            <caption>
              {{
                data().title
              }}
              — accessible data
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  {{ data().type === 'line' ? 'Saudi date' : 'Category' }}
                </th>
                @for (item of data().series; track item.name) {
                  <th scope="col">{{ item.name }}</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (
                category of data().categories;
                track $index;
                let index = $index
              ) {
                <tr>
                  <th scope="row">{{ category }}</th>
                  @for (item of data().series; track item.name) {
                    <td>{{ item.data[index] }}</td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
      </details>
    } @else {
      <div class="empty">
        <i class="fa fa-chart-column" aria-hidden="true"></i>
        <strong>No activity in this view</strong>
        <p>Try another date range, branch, or invoice type.</p>
      </div>
    }
  </article>`,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }
      .chart-panel {
        height: 100%;
        border: 1px solid var(--zc-border);
        border-radius: 12px;
        padding: 22px;
        background: var(--zc-panel);
        color: var(--zc-text);
      }
      h3 {
        font-size: 14px;
        font-weight: 700;
        margin: 0;
      }
      header p {
        color: var(--zc-muted);
        font-size: 11px;
        margin: 6px 0 14px;
      }
      .plot {
        min-height: 300px;
      }
      details {
        border-top: 1px solid var(--zc-border);
        padding-top: 10px;
      }
      summary {
        cursor: pointer;
        font-size: 11px;
        color: var(--zc-muted);
      }
      summary:focus-visible {
        outline: 2px solid #009689;
      }
      .data-scroll {
        overflow-x: auto;
        max-height: 260px;
      }
      table {
        width: 100%;
        font-size: 12px;
        text-align: start;
      }
      th,
      td {
        padding: 8px;
        border-bottom: 1px solid var(--zc-border);
        text-align: start;
      }
      caption {
        padding: 10px;
      }
      .empty {
        min-height: 330px;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-direction: column;
        gap: 12px;
        color: var(--zc-muted);
        text-align: center;
        font-size: 12px;
      }
      .empty i {
        font-size: 28px;
        opacity: 0.5;
      }
      .empty p {
        margin: 0;
      }
    `,
  ],
})
export class ComplianceChartComponent {
  data = input.required<ChartData>();
  dark = input(false);
  hasData = computed(() =>
    this.data().series.some((s) => s.data.some((v) => v > 0)),
  );
  series = computed<ApexAxisChartSeries | ApexNonAxisChartSeries>(() =>
    this.data().type === 'donut'
      ? this.data().series[0].data
      : this.data().series,
  );
  chart = computed<ApexChart>(() => ({
    type: this.data().type,
    height: 300,
    width: '100%',
    background: 'transparent',
    foreColor: this.dark() ? '#cbd5e1' : '#526078',
    fontFamily: 'inherit',
    toolbar: { show: false },
    animations: { enabled: false },
    stacked: this.data().stacked,
    redrawOnParentResize: true,
    redrawOnWindowResize: true,
    parentHeightOffset: 0,
  }));
  plotOptions = computed<ApexPlotOptions>(() => ({
    bar: {
      horizontal: this.data().horizontal,
      borderRadius: 4,
      columnWidth: '42%',
      barHeight: '44%',
    },
    pie: { donut: { size: '72%' } },
  }));
  xaxis = computed<ApexXAxis>(() => ({
    categories: this.data().categories,
    tickAmount: 7,
    labels: { rotate: -30, trim: true, hideOverlappingLabels: true },
    axisBorder: { show: false },
    axisTicks: { show: false },
  }));
  yaxis: ApexYAxis = { min: 0, decimalsInFloat: 0, forceNiceScale: true };
  tooltip = computed<ApexTooltip>(() => ({
    theme: this.dark() ? 'dark' : 'light',
    y: {
      formatter: (value: number) =>
        `${value.toLocaleString('en-SA')} ${this.data().unit || (this.data().type === 'line' ? 'attempts' : 'invoices')}`,
    },
  }));
}
