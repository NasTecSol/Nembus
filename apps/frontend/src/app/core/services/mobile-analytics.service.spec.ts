import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { MobileAnalyticsService } from './mobile-analytics.service';
import { MobileEngineService } from './mobile-engine.service';

describe('MobileAnalyticsService', () => {
  let service: MobileAnalyticsService;
  let fetchSpy: jasmine.Spy;

  beforeEach(() => {
    const mockEngine = {
      baseUrl: signal('http://127.0.0.1:41234'),
      localToken: signal('secret-local-token'),
    };

    TestBed.configureTestingModule({
      providers: [
        MobileAnalyticsService,
        { provide: MobileEngineService, useValue: mockEngine },
      ],
    });

    service = TestBed.inject(MobileAnalyticsService);
    fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ code: 200, message: 'OK', data: { accepted: 1 } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })
    );
  });

  afterEach(() => {
    service.ngOnDestroy();
  });

  it('queues screen views and flushes them to /api/mobile/telemetry/events with local token', async () => {
    service.trackScreenView('/dashboard/pos?tab=retail');
    expect(service.getQueuedCount()).toBe(1);

    await service.flush();
    expect(service.getQueuedCount()).toBe(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [url, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:41234/api/mobile/telemetry/events');
    expect((init.headers as Record<string, string>)['X-Local-Engine-Token']).toBe('secret-local-token');

    const body = JSON.parse(init.body as string);
    expect(body.events.length).toBe(1);
    expect(body.events[0].name).toBe('screen_view');
    expect(body.events[0].screen).toBe('/dashboard/pos');
  });

  it('immediately flushes UI errors with error_type and message', async () => {
    service.trackError(new TypeError('Broken cart item'), {
      errorType: 'angular_error',
      screen: '/dashboard/pos',
    });

    await Promise.resolve();
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const [, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.events[0].category).toBe('error');
    expect(body.events[0].error_type).toBe('angular_error');
    expect(body.events[0].error_message).toContain('Broken cart item');
  });

  it('records checkout events with mode, payment_method, and offline flag', async () => {
    service.trackCheckout({
      mode: 'restaurant',
      paymentMethod: 'cash',
      offline: true,
      status: 'ok',
      total: 42.5,
    });

    await service.flush();
    const [, init] = fetchSpy.calls.mostRecent().args as [string, RequestInit];
    const body = JSON.parse(init.body as string);
    expect(body.events[0].name).toBe('checkout_completed');
    expect(body.events[0].mode).toBe('restaurant');
    expect(body.events[0].payment_method).toBe('cash');
    expect(body.events[0].offline).toBeTrue();
  });
});
