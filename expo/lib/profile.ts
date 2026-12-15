import { useQuery } from '@tanstack/react-query';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { supabase } from '@/lib/supabase';

export const AVATAR_BUCKET = 'avatars';
export const USERNAME_PATTERN = /^[A-Za-z0-9_.]{3,20}$/;

export interface UserProfile {
  id: string;
  email?: string | null;
  username?: string | null;
  avatar_url?: string | null;
}

export type ProfileErrorCode = 'invalid' | 'taken' | 'setup' | 'failed';

export class ProfileError extends Error {
  constructor(public code: ProfileErrorCode, message?: string) {
    super(message ?? code);
  }
}

export const profileQueryKey = (userId?: string) => ['user-profile', userId] as const;

export function useProfile(userId?: string) {
  return useQuery({
    queryKey: profileQueryKey(userId),
    queryFn: async (): Promise<UserProfile | null> => {
      if (!userId) return null;
      const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
      if (error) {
        if (__DEV__) console.error('profile_fetch_failed', error.message);
        return null;
      }
      return data as UserProfile | null;
    },
    enabled: !!userId,
  });
}

/** Maps Supabase errors to cases the UI explains. */
function toProfileError(error: { code?: string; message?: string; statusCode?: string | number } | null): ProfileError {
  const code = error?.code ?? '';
  const message = error?.message ?? '';
  if (code === '23505') return new ProfileError('taken', message);
  if (code === '23514') return new ProfileError('invalid', message);
  // Missing column / bucket: the server script has not been run yet.
  if (code === 'PGRST204' || code === '42703' || /bucket not found/i.test(message)) {
    return new ProfileError('setup', message);
  }
  return new ProfileError('failed', message);
}

export async function saveUsername(userId: string, email: string | undefined, raw: string): Promise<string | null> {
  const username = raw.trim();
  if (username && !USERNAME_PATTERN.test(username)) throw new ProfileError('invalid');
  const { error } = await supabase
    .from('profiles')
    .upsert({ id: userId, ...(email ? { email } : {}), username: username || null, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) throw toProfileError(error);
  return username || null;
}

async function removeOwnAvatarFiles(userId: string, keep?: string) {
  const { data } = await supabase.storage.from(AVATAR_BUCKET).list(userId, { limit: 100 });
  const stale = (data ?? []).map(f => `${userId}/${f.name}`).filter(path => path !== keep);
  if (stale.length) await supabase.storage.from(AVATAR_BUCKET).remove(stale);
}

/** Resizes the picked image to a 512px square JPEG, uploads it and stores its URL. */
export async function uploadAvatar(
  userId: string,
  email: string | undefined,
  localUri: string,
  size?: { width: number; height: number },
): Promise<string> {
  const context = ImageManipulator.manipulate(localUri);
  // Centre-crop to a square first so a non-square pick is never stretched.
  if (size && size.width > 0 && size.height > 0 && size.width !== size.height) {
    const side = Math.min(size.width, size.height);
    context.crop({
      originX: Math.floor((size.width - side) / 2),
      originY: Math.floor((size.height - side) / 2),
      width: side,
      height: side,
    });
  }
  context.resize({ width: 512, height: 512 });
  const rendered = await context.renderAsync();
  const result = await rendered.saveAsync({ compress: 0.8, format: SaveFormat.JPEG });

  const body = await (await fetch(result.uri)).arrayBuffer();
  const path = `${userId}/avatar-${Date.now()}.jpg`;
  const { error: uploadError } = await supabase.storage
    .from(AVATAR_BUCKET)
    .upload(path, body, { contentType: 'image/jpeg', upsert: false });
  if (uploadError) throw toProfileError(uploadError as { message?: string });

  const url = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path).data.publicUrl;
  const { error } = await supabase
    .from('profiles')
    .upsert({ id: userId, ...(email ? { email } : {}), avatar_url: url, updated_at: new Date().toISOString() }, { onConflict: 'id' });
  if (error) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw toProfileError(error);
  }
  await removeOwnAvatarFiles(userId, path).catch(() => {});
  return url;
}

export async function removeAvatar(userId: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ avatar_url: null, updated_at: new Date().toISOString() })
    .eq('id', userId);
  if (error) throw toProfileError(error);
  await removeOwnAvatarFiles(userId).catch(() => {});
}
