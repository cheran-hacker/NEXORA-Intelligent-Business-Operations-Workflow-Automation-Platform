export function parseCookies(req, _res, next) {
  const raw = req.headers.cookie || "";
  req.cookies = Object.create(null);

  for (const pair of raw.split(";")) {
    const separator = pair.indexOf("=");
    if (separator <= 0) continue;

    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    try {
      req.cookies[name] = decodeURIComponent(value);
    } catch {
      req.cookies[name] = "";
    }
  }
  next();
}

