# Fahim Official Smart Live TV — আলাদা Admin Software + Android TV APK + Hosting গাইড

## ১. এখন আর্কিটেকচার কীভাবে আলাদা করা হয়েছে
- **মেইন টিভি অ্যাপ (Viewer App / APK):**
  - এখানে এখন **কোনো Admin Panel বা Admin বাটন নেই** — শুধুমাত্র লাইভ টিভি চ্যানেল, প্লেয়ার, সাবস্ক্রিপশন অ্যাক্টিভেশন, হেল্পলাইন এবং সাপোর্ট।
  - আপনি যাঁদের **এডমিন সফটওয়্যার থেকে অনুমতি / অ্যাক্টিভ** করবেন (ফোন নম্বর, MAC অ্যাড্রেস বা পেমেন্ট অনুমোদন), শুধুমাত্র তাঁরাই চালাতে পারবেন।
  - **Android TV / Smart TV রিমোট সাপোর্ট (NO Mouse Mode):** `Arrow Up / Down / Left / Right`, `OK / Enter`, `Back`, `Channel Up / Down`, `0-9` নম্বর দিয়ে সরাসরি রিমোটে সব কাজ করবে।
- **আলাদা এডমিন সফটওয়্যার (Standalone Admin Controller):**
  - সম্পূর্ণ আলাদা বিল্ড (`npm run build:admin` → `dist-admin/`) — এর ভেতরে কোনো টিভি প্লেয়ার লোড হয় না।
  - সরাসরি আপনার মেইন টিভি ব্যাকএন্ড সার্ভারের (`https://fahim-official-smart-live-tv-tube.onrender.com`) সাথে রিয়েল-টাইম সিঙ্কে যুক্ত।
  - এখান থেকে সাবস্ক্রাইবার অ্যাক্টিভ, MAC যোগ, দাম/প্ল্যান, লোগো, নোটিশ বা চ্যানেল ক্রম বদলালে **সাথে সাথে মেইন টিভি অ্যাপ ও APK-তে অটোমেটিক আপডেট হবে।**

---

## ২. কোথায় ও কীভাবে হোস্ট করবেন (সম্পূর্ণ ফ্রি-তে সম্ভব!)

### ক) মেইন টিভি ব্যাকএন্ড + ওয়েব অ্যাপ (Render Web Service — আপনার বর্তমান হোস্টিং)
- **URL:** `https://fahim-official-smart-live-tv-tube.onrender.com`
- Render Dashboard → আপনার Web Service → **Environment Variables**-এ এই ভেরিয়েবলগুলো দিন:
  - `NODE_ENV` = `production`
  - `SESSION_SECRET` = যেকোনো লম্বা গোপন স্ট্রিং
  - `ADMIN_PASSCODE` = আপনার গোপন এডমিন পাসকোড
  - `ADMIN_ALLOWED_ORIGINS` = আপনার আলাদা এডমিন সফটওয়্যারের URL (যেমন: `https://fahim-tv-admin-controller.onrender.com`)
- GitHub-এ push করলেই `render.yaml` দিয়ে অটোমেটিক ডিপ্লয় হবে।

### খ) আলাদা এডমিন সফটওয়্যার (Render Static Site / Netlify / Vercel)
১. **Render Static Site (সবচেয়ে সহজ):**
   - Render Dashboard → **New +** → **Static Site** → একই GitHub Repo সিলেক্ট করুন।
   - **Build Command:** `npm install --include=dev && npm run build:admin`
   - **Publish Directory:** `dist-admin`
   - **Environment Variable:** `VITE_API_BASE_URL` = `https://fahim-official-smart-live-tv-tube.onrender.com`
   - **Redirects/Rewrites:** Source `/*` → Destination `/admin.html` (Action: **Rewrite**)
   - ডিপ্লয় হলে আপনি পাবেন সম্পূর্ণ আলাদা একটা **এডমিন URL** (যেমন: `https://fahim-tv-admin-controller.onrender.com`)!
   - ফোনে Chrome থেকে খুলে **Add to Home screen / Install App** করলেই এটি আপনার ফোনে আলাদা এডমিন অ্যাপ হিসেবে বসে যাবে।
   *(বিকল্প: একই `dist-admin` ফোল্ডার Netlify বা Vercel-এ আপলোড করেও ফ্রি-তে চালাতে পারবেন।)*

2. **AI Studio / একই ডোমেইন থেকে সরাসরি ব্যবহার করতে:**
   - `/admin` পথে গেলে আলাদা এডমিন সফটওয়্যারটি সরাসরি খুলে যাবে।

---

## ৩. Android TV APK বানানোর নিয়ম (কোনো Mouse Mode ছাড়া, রিমোট দিয়ে চলবে)
`android-tv/` ফোল্ডারে দুটি রেডি ফাইল দেওয়া হয়েছে:
- `android-tv/AndroidManifest.xml` — এতে `LEANBACK_LAUNCHER` চালু এবং `touchscreen required="false"` দেওয়া আছে, তাই টিভি হোম স্ক্রিনে সরাসরি অ্যাপ আইকন/ব্যানার আসবে এবং **কোনো মাউস মোড ছাড়াই রিমোটে চলবে।**
- `android-tv/MainActivity.kt` — এতে টিভি রিমোটের `DPAD UP/DOWN/LEFT/RIGHT/OK/BACK/CH+/CH-` বাটনগুলো সরাসরি অ্যাপে ম্যাপ করা আছে।

**APK তৈরি করতে:**
1. পিসিতে **Android Studio** খুলে নতুন **Empty Views Activity (Kotlin)** প্রজেক্ট তৈরি করুন (`package`: `com.fahimofficial.smartlivetv`)।
2. `app/src/main/AndroidManifest.xml` ও `MainActivity.kt` ফাইল দুটি এই `android-tv/` ফোল্ডারের ফাইল দিয়ে রিপ্লেস করুন।
3. `res/drawable/tv_banner.png` (320×180px) এবং `res/mipmap` আইকন যোগ করুন।
4. **Build → Build Bundle(s) / APK(s) → Build APK(s)** ক্লিক করলেই রেডি **Android TV APK** তৈরি হয়ে যাবে!
   *(দ্রুত বিকল্প: `pwabuilder.com`-এ আপনার Render URL দিয়েও APK বানানো যায়, তবে **Android Studio + `android-tv/` ফাইল** ব্যবহার করলে রিমোট কন্ট্রোল ও Zero Mouse Mode সবচেয়ে নিখুঁতভাবে কাজ করে।)*
