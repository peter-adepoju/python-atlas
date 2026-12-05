// Site settings you can edit. Leave the Supabase values empty to run the site
// without accounts: progress is then kept on each device only.
window.COURSE_CONFIG = {
  courseName: "Python Atlas",
  // From Supabase: Project Settings, API Keys. The publishable key is safe to publish.
  supabaseUrl: "https://nuphuxycxucoeiwaaarf.supabase.co",
  supabaseAnonKey: "sb_publishable_pZK1DAZ1wH4c2sr_Q1ulbg_mQu24fJf",
  // Where Pyodide (Python for the browser) is loaded from.
  pyodideIndexURL: "https://cdn.jsdelivr.net/pyodide/v314.0.7/full/",
  tutorEnabled: true,
  // Set to true once Google is switched on in Supabase (Authentication, Sign In / Providers, Google).
  googleSignIn: true,
  // For "Save to Google Drive" in notes: an OAuth client ID (Web application) from Google Cloud, with
  // this site's address under "Authorised JavaScript origins" and the Google Drive API switched on.
  // A client ID is public, not a secret. Leave it empty to hide the Drive button.
  googleClientId: "976240434638-pilprf45td3t35gr4jcsjuugfjkdk788.apps.googleusercontent.com",
};
