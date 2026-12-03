import { createClient } from '@supabase/supabase-js';

const getEnvVar = (key) => {
  if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key]) {
    return import.meta.env[key];
  }
  if (typeof process !== 'undefined' && process.env && process.env[key]) {
    return process.env[key];
  }
  return undefined;
};

const supabaseUrl = getEnvVar('VITE_SUPABASE_URL') || 'https://placeholder-project.supabase.co';
const supabaseKey = getEnvVar('VITE_SUPABASE_PUBLISHABLE_KEY') || 'placeholder-publishable-key';

export const supabase = createClient(supabaseUrl, supabaseKey);

