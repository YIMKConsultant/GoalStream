@echo off
REM Runs the Flutter checks for GoalStream and saves everything to build\verify_log.txt
cd /d "%~dp0.."
if not exist build mkdir build
set LOG=build\verify_log.txt
echo ===== flutter --version ===== > %LOG%
call flutter --version >> %LOG% 2>&1
echo. >> %LOG%
echo ===== flutter pub get ===== >> %LOG%
call flutter pub get >> %LOG% 2>&1
echo. >> %LOG%
echo ===== flutter analyze ===== >> %LOG%
call flutter analyze --no-fatal-infos >> %LOG% 2>&1
echo. >> %LOG%
echo ===== flutter test ===== >> %LOG%
call flutter test >> %LOG% 2>&1
echo. >> %LOG%
echo ===== flutter build apk --release ===== >> %LOG%
call flutter build apk --release >> %LOG% 2>&1
echo. >> %LOG%
echo ===== DONE ===== >> %LOG%
echo.
echo Finished. Log saved to %CD%\%LOG%
pause
