import { z } from 'zod';

export const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
export const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24h)');
export const phone = z.string().trim().regex(/^[0-9+\-\s]{7,15}$/, 'Enter a valid phone number');
export const text = (max = 500) => z.string().trim().min(1, 'Required').max(max);
export const optionalText = (max = 2000) => z.string().trim().max(max).optional().nullable();
export const money = z.coerce.number().min(0).max(10_000_000).multipleOf(0.01, 'At most 2 decimals');
export const percent = z.coerce.number().min(0).max(100);
export const id = z.coerce.number().int().positive();
