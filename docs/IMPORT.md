# Bring your old resumes into BrewCV

BrewCV reads Word files itself, on your device, with nothing uploaded. Start there. An AI assistant is optional: use it when BrewCV put a line in the wrong place, or to tidy a hard layout. BrewCV then checks every word the assistant gives back against your own file, so a reworded line, a fixed typo or an invented date can't slip in unnoticed.

The steps are written for an iPad; they are the same on a computer.

## Before you start

- **Open BrewCV from your Home Screen.** In Safari, open the app, tap **Share › Add to Home Screen**, and use that icon from then on. Safari clears a website's saved data after about a week without a visit; an app on the Home Screen keeps it.
- **Use the whole screen.** In a narrow Split View window BrewCV shows a note instead of the app.
- **Have each resume as a Word file (.docx) in the Files app.** DOCX reads exactly.
  - *Google Docs:* open the document, tap **⋯ › Share & export › Save as Word (.docx)**, and save it to Files. A Google Doc can't be opened as it is.
  - *Word:* the .docx is the file already. If it is in OneDrive, it shows in Files under OneDrive.
  - A PDF works too, but check how it was read. A scan or a photo has no text, so BrewCV can't read it or check an assistant's words against it.

## Step 1: give BrewCV your files

1. On the start screen tap **Open or import a file**. Later it is in the menu: **Open or import a file…**
2. Tap **Choose files…** and pick all your old resumes.
3. BrewCV reads them. Your career starts from the newest file, and the older files offer only what they add. Look the lines over, then tap **Continue** and **Add … changes to Career**.

Your files are now in the **Library**, with their text. If your career looks right, you are done. Every import saves a checkpoint first: **History and checkpoints…** in the menu takes it back.

## Step 2 (optional): ask an AI assistant

Do this for one resume at a time, after step 1, so BrewCV has the original to check against.

1. In your assistant's app, start a new chat, attach **the same .docx** you gave BrewCV, and send this:

   > Turn the attached resume into one JSON Resume (the jsonresume.org schema), in a single code block, with nothing before or after it. Copy every text word for word from the file. Do not correct, shorten, merge, reorder or invent anything, dates included. Keep each bullet as one separate string in `work[].highlights`. Write dates as YYYY-MM, or YYYY if the file gives only a year. Set `meta.source` to the file's exact name, with its extension. Leave out anything that does not fit a field.

2. Tap **Copy** under the code block. (Copying the whole reply works too: BrewCV takes its first code block.)
3. In BrewCV open the menu's **Open or import a file…**, open **Or paste JSON, or the text of a resume**, paste, and tap **Read it**.
4. The card says either *Every text is in <your file>* or *N texts are not in <your file>*. If it says *Not checked against an original*, choose your file under **Check the words against**.
5. Tap **Add to Career…**. Don't choose *Replace*: replacing takes every line without the check.
6. The merge preview lists what the assistant's version would change. Lines under **Not in <your file>** start unticked, with your file's own line beside them: tick only those that are right. Then tap **Merge … changes**.

Repeat for the next resume, in a new chat.

## Good to know

- **Privacy.** A file you attach in a chat goes to the assistant's company. Step 1 keeps everything on your iPad.
- **Languages.** For now, BrewCV reads the file you paste as English. If your resumes are in another language, use step 1 only.
- **Back up.** BrewCV keeps your work in the browser. Now and then tap **Export › Save** and keep the file in Files: it holds everything, and opening it on another device brings it all back.
