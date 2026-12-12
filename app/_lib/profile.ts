import { getEmailAuth } from "./email-auth";

export const PROFILE_PATH = "/profile/settings";
export const NAME_LIMIT = 80;
export const AVATAR_ACCEPT = "image/jpeg,image/png,image/webp";
const AVATAR_FORMATS = new Set(AVATAR_ACCEPT.split(","));
const MAX_AVATAR_BYTES = 49_152;
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;

export type Profile = { name: string; avatar: string | null };
export type ProfileChange = { name: string; avatar?: never } | { avatar: string | null; name?: never };
export const EMPTY_PROFILE: Profile = { name: "", avatar: null };

export function cleanName(input: string) {
  const name = input.trim();
  if (name.length > NAME_LIMIT || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(name)) {
    throw new Error("Use a name of 80 characters or fewer, on one line.");
  }
  return name;
}

export function avatarInitial(email: string) {
  const [initial] = email.trim();
  return initial?.toLocaleUpperCase() || "A";
}

function parseProfile(value: unknown): Profile {
  if (!value || typeof value !== "object") return EMPTY_PROFILE;
  const name = "display_name" in value && typeof value.display_name === "string" ? value.display_name : "";
  const avatar = "avatar" in value && typeof value.avatar === "string" &&
    value.avatar.length <= MAX_AVATAR_BYTES * 4 / 3 + 24 && /^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(value.avatar)
    ? value.avatar : null;
  return { name, avatar };
}

export async function readProfile(userId: string, signal: AbortSignal) {
  const client = getEmailAuth();
  if (!client) throw new Error("Profile settings are unavailable.");
  const { data, error } = await client.from("airveek_profiles").select("display_name,avatar").eq("user_id", userId).abortSignal(signal).maybeSingle();
  if (error) throw new Error("Couldn’t load your profile.");
  return parseProfile(data);
}

export async function writeProfile(userId: string, change: ProfileChange) {
  const client = getEmailAuth();
  if (!client) throw new Error("Profile settings are unavailable.");
  const nameChange = change.name !== undefined;
  const { data, error } = await client.rpc("airveek_save_profile", {
    p_expected_user: userId, p_field: nameChange ? "name" : "avatar",
    p_value: nameChange ? cleanName(change.name) : change.avatar,
  });
  if (error) throw new Error("Couldn’t save your changes. Try again.");
  return parseProfile(data);
}

export async function prepareAvatar(file: File) {
  if (!AVATAR_FORMATS.has(file.type) || !file.size || file.size > MAX_UPLOAD_BYTES) {
    throw new Error("Choose a JPG, PNG, or WebP image under 8 MB.");
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("Couldn’t read that image. Choose another file.");
  }
  try {
    if (bitmap.width * bitmap.height > MAX_IMAGE_PIXELS) {
      throw new Error("That image is too large. Choose one under 24 megapixels.");
    }
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Couldn’t prepare your avatar.");
    const side = Math.min(bitmap.width, bitmap.height);
    canvas.width = canvas.height = 192;
    context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 192, 192);
    for (const quality of [0.84, 0.65, 0.45]) {
      const data = canvas.toDataURL("image/webp", quality);
      if (data.startsWith("data:image/webp;base64,") && data.length <= MAX_AVATAR_BYTES * 4 / 3 + 24) return data;
    }
    throw new Error("Couldn’t make the image small enough. Choose another file.");
  } finally {
    bitmap.close();
  }
}

export async function deleteAccount(expectedUser: string, confirmation: string) {
  const client = getEmailAuth();
  const project = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const session = (await client?.auth.getSession())?.data.session;
  if (!client || !project || !key || !session || session.user.id !== expectedUser) return "signed-out";
  const response = await fetch(`${project}/functions/v1/delete-account`, {
    method: "POST",
    headers: { Authorization: `Bearer ${session.access_token}`, apikey: key, "Content-Type": "application/json" },
    body: JSON.stringify({ confirmation }),
    cache: "no-store",
    credentials: "omit",
    signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 409) return "reauth";
  if (response.status === 401) return "signed-out";
  if (!response.ok) throw new Error("Couldn’t delete your account. Try again.");
  await client.auth.signOut({ scope: "local" });
  return "deleted";
}
