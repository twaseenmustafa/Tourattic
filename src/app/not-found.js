import { Brand, Empty } from "./ui";

export default function NotFound() {
  return <div className="full"><div className="top"><Brand /></div><Empty who="mountain" title="Nothing is here" text="The address may be wrong."><a className="btn" href="/">Go to Tourattic</a></Empty></div>;
}
