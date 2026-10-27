import { getTestDb } from './dbHolder';
import { saveSetting } from '@/db/settings';

export const testDb = () => getTestDb();
export const markOnboarded = () => saveSetting(getTestDb(), 'onboardingComplete', true);
