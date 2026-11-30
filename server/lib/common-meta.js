// Small re-export bundle used by meta routes.
export { h, all, json, companySettings } from './common.js';
import { getSetting } from '../db.js';
export const getSettingSafe = (k, f) => getSetting(k, f);
