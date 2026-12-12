import { getDictionary } from "../dictionaries";

export default async function Forbidden() {
  const dict = await getDictionary();
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center text-center">
      <p className="font-sign text-8xl font-black text-danger sm:text-9xl">403</p>
      <h1 className="mt-4 text-4xl font-bold sm:text-5xl">{dict.admin.forbiddenTitle}</h1>
      <p className="mt-4 text-lg text-muted">{dict.admin.forbidden}</p>
    </div>
  );
}
