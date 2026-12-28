"use client";
import { Brand, Empty } from "./ui";

export default function Broken() {
  return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="This page did not open" text="Your photos and videos are safe."><button className="btn" onClick={() => location.reload()}>Try again</button></Empty></div>;
}
