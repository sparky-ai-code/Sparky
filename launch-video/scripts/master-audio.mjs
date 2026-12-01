// Reverb + loudness master for the generated bed (needs ffmpeg on PATH).
import { execFileSync } from "node:child_process";
execFileSync("ffmpeg", ["-v", "error", "-y", "-i", "public/music.raw.wav", "-af",
  "aecho=0.8:0.55:70|140|260:0.30|0.22|0.15,highpass=f=35,lowpass=f=15000,loudnorm=I=-15:TP=-1.5:LRA=8,afade=t=in:st=0:d=0.4,afade=t=out:st=54.6:d=1.4",
  "-t", "56", "-ar", "44100", "public/music.wav"], { stdio: "inherit" });
console.log("mastered public/music.wav");
