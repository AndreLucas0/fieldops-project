import { of, throwError } from 'rxjs';

import type { Page } from '../models/page.model';
import { fetchAllPages } from './fetch-all-pages';

function page(n: number, totalPages: number, content: number[]): Page<number> {
  return { content, page: n, size: 2, totalElements: content.length, totalPages };
}

describe('fetchAllPages', () => {
  it('pede só a página 0 quando totalPages é 1', async () => {
    const fetchPage = vi.fn((n: number) => of(page(n, 1, [1, 2])));
    let result: number[] = [];
    fetchAllPages(fetchPage).subscribe((items) => (result = items));
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(fetchPage).toHaveBeenCalledWith(0);
    expect(result).toEqual([1, 2]);
  });

  it('concatena as páginas restantes em ordem', () => {
    const pages = [page(0, 3, [1, 2]), page(1, 3, [3, 4]), page(2, 3, [5])];
    const fetchPage = vi.fn((n: number) => of(pages[n]));
    let result: number[] = [];
    fetchAllPages(fetchPage).subscribe((items) => (result = items));
    expect(fetchPage.mock.calls.map(([n]) => n)).toEqual([0, 1, 2]);
    expect(result).toEqual([1, 2, 3, 4, 5]);
  });

  it('termina com segurança quando totalPages é 0 ou ausente', () => {
    const fetchPage = vi.fn(() => of({ content: [] } as unknown as Page<number>));
    let result: number[] | null = null;
    fetchAllPages(fetchPage).subscribe((items) => (result = items));
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(result).toEqual([]);
  });

  it('propaga erro de qualquer página', () => {
    const fetchPage = vi.fn((n: number) =>
      n === 0 ? of(page(0, 2, [1])) : throwError(() => new Error('falha')),
    );
    let error: unknown;
    fetchAllPages(fetchPage).subscribe({ error: (e: unknown) => (error = e) });
    expect(error).toBeInstanceOf(Error);
  });
});
