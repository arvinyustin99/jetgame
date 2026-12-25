# v1.14 eighth round (fin light, elevators, merged Cloudy) - uncommitted in jetgame
- Fin flicker cause: three r187 `updateWorldMatrix(true,false)` skips a child whose own matrix did not change, so `model.body.matrixWorld` was one frame old. Use `root.updateMatrixWorld()` after moving the model (syncModel does now).
- Fin light is baked: geometry attribute `aFin`, uniform `game.finK`. `game.finU` is gone.
- Elevators: pitch only (the owner asked for this directly in this session).
- `world.cb` / CbField are gone; everything is in `world.cloudy` (CloudyLayer). Weather ids: fair, cloudy (`weatherId()` maps old ones).
- Full numbers: CHANGELOG.md, "v1.14 (eighth round)".
