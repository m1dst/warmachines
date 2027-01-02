/** Method + path-pattern router (ADR-0009; spec 011-adopt-radio-kit: radio-kit's, over War Machines' Env). */
import { Router as KitRouter, type Handler as KitHandler, type RequestContext as KitRequestContext } from '@sdarc/radio-kit/http';
import type { Env } from '../env.js';
import { ApiError } from './errors.js';

export type RequestContext = KitRequestContext<Env>;
export type Handler = KitHandler<Env>;

/** What the router answers for an address that does not exist, word for word. */
export const unknownAddress = () => new ApiError('NOT_FOUND', 'No such API endpoint');

export class Router extends KitRouter<Env> {
  /**
   * In the organiser area a wrong method answers as an unknown address does, for everyone: a 405
   * would tell a visitor that the address exists (spec 020, FR-2005).
   */
  override match(method: string, path: string): ReturnType<KitRouter<Env>['match']> {
    try {
      return super.match(method, path);
    } catch (e) {
      if (path.split('/').filter(Boolean)[0] === 'organiser') throw unknownAddress();
      throw e;
    }
  }
}
