import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuditOverviewComponent } from './audit-overview.component';

const emptyPage = { content: [], totalElements: 0, totalPages: 0, page: 0, size: 20 };

describe('AuditOverviewComponent (FE-W23)', () => {
  it('envia ação e inspeção ao filtrar, sem recarregar a página', () => {
    TestBed.configureTestingModule({
      imports: [AuditOverviewComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    const fixture = TestBed.createComponent(AuditOverviewComponent);
    const backend = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    backend.expectOne((r) => r.url.endsWith('/audit-events')).flush(emptyPage);

    const element = fixture.nativeElement as HTMLElement;
    const [action, inspection] = Array.from(element.querySelectorAll('input'));
    action.value = 'inspection_approved ';
    action.dispatchEvent(new Event('input'));
    inspection.value = 'be4ee7f9-65dd-4761-9804-84355413d58c';
    inspection.dispatchEvent(new Event('input'));

    const submit = new Event('submit', { cancelable: true });
    element.querySelector('form')!.dispatchEvent(submit);

    // Sem a diretiva de formulário, o envio nativo recarregava a página e ignorava os filtros.
    expect(submit.defaultPrevented).toBe(true);
    const request = backend.expectOne((r) => r.url.endsWith('/audit-events'));
    expect(request.request.params.get('action')).toBe('inspection_approved');
    expect(request.request.params.get('inspectionId')).toBe('be4ee7f9-65dd-4761-9804-84355413d58c');
    expect(request.request.params.get('page')).toBe('0');
    request.flush(emptyPage);
    backend.verify();
  });
});
