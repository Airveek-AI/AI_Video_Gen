import { Crop, Film, Instagram, Maximize2, MessageSquareText, Quote } from "lucide-react";

export const presets = [
  { id: "create-social-video", title: "Create a social video", mobileTitle: "Make a social video", prompt: "Create a social video from these clips.", icon: Instagram },
  { id: "add-subtitles", title: "Add beautiful subtitles to your video", mobileTitle: "Add subtitles", prompt: "Add beautiful, easy-to-read subtitles to this video.", icon: Quote },
  { id: "clip-long-video", title: "Clips from a long video", mobileTitle: "Clip a long video", prompt: "Cut this interview down to the best 45 seconds.", icon: Film },
  { id: "resize-for-socials", title: "Resize for socials", mobileTitle: "Resize for socials", prompt: "Resize this video for a vertical 9:16 social post.", icon: Maximize2 },
  { id: "reframe-video", title: "Reframe a video", mobileTitle: "Reframe a video", prompt: "Reframe this video to keep the subject centered.", icon: Crop },
  { id: "critique-video", title: "Critique video", mobileTitle: "Critique video", prompt: "Review this video and suggest edits to improve it.", icon: MessageSquareText },
] as const;

// A built-in style, or a team template (id starts with "t-", with the version it was picked at). An empty poster has no picture.
// `own` marks a creator's own style (private to them): the tile and the send look up whether it is still being made.
// `unresolved`: only the id is known (the style of a chat); its name and picture come from the lists (see styleNow).
export type VideoStyle = { id: string; label: string; poster: string; clip: string; version?: number; own?: boolean; unresolved?: boolean };

const styleCatalog = [
  ["quick-class", "Quick Class", "01a23bcd-b07b-70e7-9df9-981c180aae4a"],
  ["secret-recipe", "Secret Recipe", "01a23bce-19c5-711b-9bca-0faab38c30db"],
  ["paper-qa", "Paper Q&A", "01a23bcf-b51e-705c-b981-86d6ffb9d69a"],
  ["studio-chat", "Studio Chat", "01a23bc7-528a-7c46-8263-f76d7953a454"],
  ["paper-explainer", "Paper Explainer", "01a23bd4-b69a-7167-a5a8-b8777e770a9b"],
  ["retro-screen", "Retro Screen", "01a23bd2-a5b2-7541-b49e-7b18c0af2317"],
  ["podcast-cut", "Podcast Cut", "01a23bd4-374a-7eba-9c50-2c938179cec8"],
  ["daily-diary", "Daily Diary", "01a23bcf-25ae-7aef-9ed8-c88f41da1eca"],
  ["spoken-word", "Spoken Word", "01a23bd3-3b80-763c-99ca-b36ca2bb7c9c"],
  ["desk-how-to", "Desk How-To", "01a23bd1-c6e2-7516-8fd6-f9fc9825512c"],
] as const;

export const styles: VideoStyle[] = styleCatalog.map(([id, label, clip]) => ({
  id,
  label,
  poster: `/styles/${id}.webp`,
  clip: `https://cdn-openedit.veed.io/prompt-templates/${id}/thumbnails/${clip}`,
}));

export const suggestions = [
  "Cut this interview down to the best 45 seconds",
  "Add animated captions to this video",
  "Turn this into a short for Instagram",
];

export const mobileSuggestions = [
  "A TikTok ad for our new running shoe, with a strong opening hook",
  ...suggestions,
];

export const tutorialUrl = "https://static-assets.veed.io/videos/openedit/tutorial-v1.webm";
