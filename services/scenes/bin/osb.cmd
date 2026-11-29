@echo off
node --experimental-strip-types --no-warnings "%~dp0..\src\toolkit\cli.ts" %*
