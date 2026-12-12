import Image from "next/image";
import { avatarInitial } from "../_lib/profile";

export function AccountAvatar({ email, avatar, size }: { email: string; avatar: string | null; size: number }) {
  return (
    <span aria-hidden="true" style={{ width: size, height: size, fontSize: Math.max(9, Math.round(size * 0.43)) }}
      className="relative grid shrink-0 place-items-center overflow-hidden rounded-full bg-stone-200 leading-none font-medium text-stone-700">
      {avatar ? <Image alt="" src={avatar} width={size} height={size} unoptimized className="size-full object-cover" /> : avatarInitial(email)}
    </span>
  );
}
