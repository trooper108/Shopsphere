/**
 * AUTH ROUTES (public URL = /api/auth + path below; the gateway strips "/api/auth")
 *
 *   POST /register  { email, password, name }  -> 201 { user, accessToken, refreshToken, expiresIn }
 *   POST /login     { email, password }        -> 200 { user, accessToken, refreshToken, expiresIn }
 *   POST /refresh   { refreshToken }           -> 200 { accessToken, refreshToken, expiresIn }
 *   POST /logout    { refreshToken }           -> 204
 *   GET  /me        (needs access token)       -> 200 { user }
 *
 * Handlers are thin: validate -> call the service -> send the result.
 */

import { Router } from "express";
import { validateBody } from "./middleware/validate";
import { requireCurrentUser } from "./middleware/currentUser";
import { loginSchema, refreshSchema, registerSchema } from "./schemas";
import * as authService from "./services/authService";

export const authRouter = Router();

authRouter.post("/register", validateBody(registerSchema), async (req, res) => {
  const result = await authService.register(req.body);
  res.status(201).json(result); // 201 Created: a new resource (the user) was made
});

authRouter.post("/login", validateBody(loginSchema), async (req, res) => {
  res.json(await authService.login(req.body));
});

authRouter.post("/refresh", validateBody(refreshSchema), async (req, res) => {
  res.json(await authService.refresh(req.body.refreshToken));
});

authRouter.post("/logout", validateBody(refreshSchema), async (req, res) => {
  await authService.logout(req.body.refreshToken);
  res.status(204).end(); // 204 No Content: success, nothing to return
});

authRouter.get("/me", async (req, res) => {
  const { id } = requireCurrentUser(req);
  res.json({ user: await authService.getProfile(id) });
});
