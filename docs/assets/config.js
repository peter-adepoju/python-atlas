// Site settings you can edit.
window.COURSE_CONFIG = {
  courseName: "Python Atlas",
  // Sign-in with Google, with each learner's progress kept in their own Google Drive: an OAuth client ID
  // (Web application) from Google Cloud, with this site's address under "Authorised JavaScript origins"
  // and the Google Drive API switched on. A client ID is public, not a secret. Leave it empty to run the
  // site without sign-in: progress is then kept on each device only.
  googleClientId: "976240434638-pilprf45td3t35gr4jcsjuugfjkdk788.apps.googleusercontent.com",
  // Where Pyodide (Python for the browser) is loaded from.
  pyodideIndexURL: "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/",
  // The tutor uses each learner's own Gemini key (see gemini.js). False hides it.
  tutorEnabled: true,
  // Accounts used to be kept with Supabase. These public values only let a device that is still signed
  // in that way bring its progress across, once. They can be removed when nobody needs that any more.
  supabaseUrl: "https://nuphuxycxucoeiwaaarf.supabase.co",
  supabaseAnonKey: "sb_publishable_pZK1DAZ1wH4c2sr_Q1ulbg_mQu24fJf",
};
