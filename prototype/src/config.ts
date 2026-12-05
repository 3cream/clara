// Change the tutor's name here and in server/emma.ts.
export const TUTOR = {
  name: "Emma",
  role: "Algebra tutor",
  // The first photo that loads is used. Save the chosen face as public/emma.png.
  // The second entry is the original in the Higgsfield account, used until then.
  photos: [
    "/emma.png",
    "https://d8j0ntlcm91z4.cloudfront.net/user_3MveJ0Jc8CrAFbT3rs4em7LrTGG/hf_20261205_085349_302c9804-e2c7-4aaa-9395-f975a4944f69.png",
  ],
  // Browser voices tried in order. The first match on the device wins.
  preferredVoices: ["Samantha", "Google US English", "Microsoft Aria", "Microsoft Jenny", "Ava", "Allison", "Female"],
};
