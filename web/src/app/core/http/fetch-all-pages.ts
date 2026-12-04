import { concat, map, of, switchMap, toArray, type Observable } from 'rxjs';

import type { Page } from '../models/page.model';

/**
 * Carrega todas as páginas de um recurso para alimentar seletores. A API limita
 * `size` a 100 (openapi.yaml), então percorremos as páginas em vez de aumentar
 * o tamanho. Páginas restantes são pedidas em sequência.
 */
export function fetchAllPages<T>(
  fetchPage: (page: number) => Observable<Page<T>>,
): Observable<T[]> {
  return fetchPage(0).pipe(
    switchMap((first) => {
      const totalPages = Number.isFinite(first.totalPages) ? first.totalPages : 0;
      const rest: Observable<T[]>[] = [];
      for (let n = 1; n < totalPages; n++) {
        rest.push(fetchPage(n).pipe(map((p) => p.content ?? [])));
      }
      return concat(of(first.content ?? []), ...rest).pipe(
        toArray(),
        map((chunks) => chunks.flat()),
      );
    }),
  );
}
