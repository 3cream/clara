// Change the tutor's name here and in server/persona.ts.
export const TUTOR = {
  name: "Clara",
  role: "Algebra tutor",
  // The first photo that loads is used. With the live face on, the avatar's own picture comes first.
  // public/clara.jpg is Clara's chosen face (full size in faces/clara.jpg).
  photos: ["/clara.jpg"],
  // Browser voices tried in order. The first match on the device wins.
  preferredVoices: ["Samantha", "Google US English", "Microsoft Aria", "Microsoft Jenny", "Ava", "Allison", "Female"],
  // How long an info box stays after Clara finishes talking, in milliseconds.
  infoLingerMs: 5000,
};

/** With the live face on, its own picture goes first, so the face matches before the video starts. */
export function preferPhoto(url: string) {
  if (!TUTOR.photos.includes(url)) TUTOR.photos.unshift(url);
}
