export { notify, today, addDays } from './common.js';
import { getSetting } from '../db.js';
export const getSettingPublic = (k, f) => getSetting(k, f);
