// One Firebase project for every WSP app: wsp-parking.
// This web config is the same one the RV lot and parking apps use. It is not a secret;
// access is controlled by firestore.rules and storage.rules in this repo.
import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

export const app = initializeApp({
  apiKey: 'AIzaSyB-kJLGk0Q5jNgcRhAMnUXqfQqKh5Snwxs',
  authDomain: 'wsp-parking.firebaseapp.com',
  projectId: 'wsp-parking',
  storageBucket: 'wsp-parking.firebasestorage.app',
  messagingSenderId: '318921297120',
  appId: '1:318921297120:web:1ef9bfe168ec4889ef1485',
});

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);

export const APP_URL = 'https://app.wsphoa.com';
