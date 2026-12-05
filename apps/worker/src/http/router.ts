/** Method + path-pattern router (ADR-0009; spec 011-adopt-radio-kit: radio-kit's, over War Machines' Env). */
import { Router as KitRouter, type Handler as KitHandler, type RequestContext as KitRequestContext } from '@sdarc/radio-kit/http';
import type { Env } from '../env.js';

export type RequestContext = KitRequestContext<Env>;
export type Handler = KitHandler<Env>;
export class Router extends KitRouter<Env> {}
