// Change the tutor's name here and in server/persona.ts.
export const TUTOR = {
  name: "Clara",
  role: "Algebra tutor",
  // The first photo that loads is used. With the live face on, the avatar's own picture comes first. Save the chosen face as public/clara.png.
  // The second entry is the original in the Higgsfield account, used until then.
  photos: [
    "/clara.png",
    "https://d8j0ntlcm91z4.cloudfront.net/user_3MveJ0Jc8CrAFbT3rs4em7LrTGG/hf_20261205_085349_302c9804-e2c7-4aaa-9395-f975a4944f69.png",
  ],
  // Browser voices tried in order. The first match on the device wins.
  preferredVoices: ["Samantha", "Google US English", "Microsoft Aria", "Microsoft Jenny", "Ava", "Allison", "Female"],
  // How long an info box stays after Clara finishes talking, in milliseconds.
  infoLingerMs: 5000,
};

/** With the live face on, its own picture goes first, so the face matches before the video starts. */
export function preferPhoto(url: string) {
  if (!TUTOR.photos.includes(url)) TUTOR.photos.unshift(url);
}
