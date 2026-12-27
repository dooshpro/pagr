const editView = document.getElementById('edit-view');
const editStatus = document.getElementById('edit-status');
const editForm = document.getElementById('edit-form');
const editContent = document.getElementById('edit-content');
const editSecret = document.getElementById('edit-secret');
const editSaveBtn = document.getElementById('edit-save-btn');
const editDeleteBtn = document.getElementById('edit-delete-btn');
const editCancel = document.getElementById('edit-cancel');

let editSlug = '';

function setBusy(busy) {
  editSaveBtn.disabled = busy;
  editDeleteBtn.disabled = busy;
}

async function showEdit(slug) {
  slug = slug.toLowerCase();
  editSlug = slug;
  editView.hidden = false;
  editCancel.href = `/${slug}`;

  if (!SLUG_RE.test(slug)) {
    editStatus.textContent = 'page not found.';
    return;
  }

  editStatus.textContent = 'loading...';
  let page;
  try {
    page = await loadPage(slug);
  } catch (err) {
    console.error(err);
    editStatus.textContent = 'could not load the page. try again in a bit.';
    return;
  }

  if (!page) { editStatus.textContent = 'page not found.'; return; }
  if (page.deleted) { editStatus.textContent = 'this page was deleted.'; return; }
  if (!page.pub) {
    editStatus.textContent = 'this page was made before edit codes existed, so it cant be edited.';
    return;
  }

  editContent.value = page.content;
  document.getElementById('edit-page-title').value = page.title || '';
  document.getElementById('edit-page-favicon').value = page.favicon || ''; 
  editSecret.value = getSecret(slug) || '';
  editStatus.textContent = '';
  editForm.hidden = false;
}

async function change(action) {
  const secret = editSecret.value.trim();
  const content = action === 'edit' 
    ? packPageData(
        editContent.value.trim(), 
        document.getElementById('edit-page-title').value.trim(), 
        document.getElementById('edit-page-favicon').value.trim()
    )
  : 'deleted';  
  if (!secret || !content) {
    editStatus.textContent = 'content and edit code are both needed.';
    return;
  }

  setBusy(true);
  editStatus.textContent = 'checking...';
  try {
    const page = await loadPage(editSlug);
    if (!page || page.deleted) throw new Error('page is gone');

    const version = page.version + 1;
    const proof = await signedProof(secret, page.pub, editSlug, version, action, content);

    editStatus.textContent = 'saving...';
    await postRow(editSlug, content, proof);
    rememberSecret(editSlug, secret);

    const done = await loadPage(editSlug, 8, p => p.version >= version);
    if (!done || done.version < version) {
      editStatus.textContent = 'sent, but it hasnt shown up yet. check the page in a minute.';
      setBusy(false);
      return;
    }

    cacheSet(editSlug, done);
    if (action === 'delete') {
      editForm.hidden = true;
      editStatus.textContent = 'page deleted.';
    } else {
      location.href = `/${editSlug}`;
    }
  } catch (err) {
    console.error(err);
    editStatus.textContent = err.message === 'wrong edit code'
      ? 'wrong edit code.'
      : 'couldnt do that: ' + err.message;
    setBusy(false);
  }
}

editForm.addEventListener('submit', (e) => {
  e.preventDefault();
  change('edit');
});

editDeleteBtn.addEventListener('click', () => {
  if (confirm('delete this page for good?')) change('delete');
});

function setImageUploadStatus(statusEl, message, isError = false) {
  if (!statusEl) return; 
  statusEl.textContent = message; 
  statusEl.dataset.state = isError ? 'error' : 'normal'; 
}

async function uploadPastedImage(file) {
  const settings = CONFIG.cloudinary;

if (!settings || !settings.cloudName) {
  throw new Error('cloudname misisng.');
}

if (!settings.uploadPreset) {
  throw new Error('upload preset missing.');
}

  if (!settings.allowedImageTypes.includes(file.type)) {
    throw new Error('use jpeg, png, webp or gif.');
  }

  if (file.size > settings.maxImageBytes) {
    throw new Error('max img size is 5mb.');
  }

  if (file.size === 0) {
    throw new Error('empty img.');
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', settings.uploadPreset);

  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(settings.cloudName)}/image/upload`;

  const response = await fetch(endpoint, {
    method: 'POST',
    body: formData,
  });

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error('invalid response.');
  }

  if (!response.ok) {
    throw new Error(
      result.error?.message || `upload failed (${response.status}).`
    );
  }

  if (!result.secure_url) {
    throw new Error('sv didnt return img url.');
  }

  return result.secure_url;
}


function insertAtCursor(editor, text) {
  const start = editor.selectionStart ?? editor.value.length;
  const end = editor.selectionEnd ?? start; 
  editor.setRangeText(text, start, end, 'end'); 
  editor.dispatchEvent(new Event('input', {bubbles: true})); 
  editor.focus();
}

function enableImagePaste(editor, statusEl) {
  if (!editor) return; 
  editor.addEventListener('paste', async (event) => {
    const items = Array.from(event.clipboardData?.items || []); 
    const imageFiles = items
      .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
      .map(item => item.getAsFile())
      .filter(Boolean);

      if (!imageFiles.length) return;
      event.preventDefault(); 
      for (const file of imageFiles) {
        setImageUploadStatus(statusEl, 'uploading img...'); 
        try {
          const imageUrl = await uploadPastedImage(file); 
          insertAtCursor(
            editor, 
            `![image](${imageUrl})`
          ); 
          setImageUploadStatus(statusEl, 'image uploaded'); 
        } catch (error) {
          console.error('img upload failed', error);
          setImageUploadStatus(
            statusEl, 
            error.message || 'img upload failed', 
            true
          ); 
        }
      }
  }); 
}

enableImagePaste(
  editContent, 
  document.getElementById('edit-upload-status')
);

setupMarkdownPreview(
  editContent, 
  document.getElementById('edit-write-link'), 
  document.getElementById('edit-preview-link'), 
  document.getElementById('edit-preview')
);