import { config, isMp3, isSupportedRecording } from "./utils/config.js";

/** Texts and rules that differ between converting and fixing metadata. */
const MODES = {
  convert: {
    subtitle: "Upload WAV or MP3 recordings and enter the required details.",
    fileLabel: "Recording (WAV, MP3)",
    accept: ".wav,.mp3,audio/wav,audio/mpeg",
    submit: "Convert files",
    busy: "Converting",
    done: "Converted",
    success: "Conversion successful",
    failure: "Batch conversion failed.",
    isAccepted: isSupportedRecording,
    fileTypeError: config.UNSUPPORTED_RECORDING_ERROR,
  },
  fix: {
    subtitle:
      "Select finished MP3s and correct their details. The selected files are replaced.",
    fileLabel: "Finished files (MP3)",
    accept: ".mp3,audio/mpeg",
    submit: "Update metadata",
    busy: "Updating",
    done: "Updated",
    success: "Update successful",
    failure: "Updating the metadata failed.",
    isAccepted: isMp3,
    fileTypeError: config.MP3_ONLY_ERROR,
  },
};

document.addEventListener("DOMContentLoaded", () => {
  const { electronAPI } = window;
  const form = document.getElementById("audioForm");
  const fileInput = document.getElementById("recordingFile");
  const fileListContainer = document.getElementById("fileListContainer");
  const fileList = document.getElementById("fileList");
  const teacherInput = document.getElementById("teacherAbbr");
  const teacherNameInput = document.getElementById("teacherName");
  const cityInput = document.getElementById("city");
  const cityNameInput = document.getElementById("cityName");
  const subjectInput = document.getElementById("subject");
  const subjectNameInput = document.getElementById("subjectName");
  const parallelWorkersInput = document.getElementById("parallelWorkers");
  const statusMessage = document.getElementById("statusMessage");
  const openBatchFolderBtn = document.getElementById("openBatchFolderBtn");
  const loadingOverlay = document.getElementById("loadingOverlay");
  const loadingText = loadingOverlay.querySelector(".loading-text");
  const loadingStatusList = document.getElementById("loadingStatusList");
  const loadingSummary = document.getElementById("loadingSummary");
  const subtitle = document.getElementById("subtitle");
  const fileInputLabel = document.getElementById("recordingFileLabel");
  const submitButton = document.getElementById("myButton");
  const modeInputs = Array.from(form.querySelectorAll('input[name="mode"]'));
  const sharedInputs = {
    teacher: teacherInput,
    teacherName: teacherNameInput,
    city: cityInput,
    cityName: cityNameInput,
    subject: subjectInput,
    subjectName: subjectNameInput,
  };
  const maxFileCount = config.MAX_FILE_COUNT;
  let loadingLineStates = [];
  /** Identifies the latest file selection, so late metadata reads are dropped. */
  let selectionId = 0;

  const getMode = () =>
    modeInputs.find((input) => input.checked)?.value === "fix"
      ? "fix"
      : "convert";

  const renderLoadingLines = () => {
    if (!loadingStatusList) {
      return;
    }

    loadingStatusList.innerHTML = "";

    loadingLineStates.forEach((lineState) => {
      const row = document.createElement("p");
      row.className = "loading-status-line";

      if (lineState.done) {
        row.textContent = `${lineState.fileName} done`;
      } else {
        row.textContent = `${lineState.fileName} ${lineState.progress}%`;
      }

      loadingStatusList.append(row);
    });
  };

  const resetLoadingLines = () => {
    loadingLineStates = [];
    renderLoadingLines();
    if (loadingSummary) {
      loadingSummary.textContent = "";
    }
  };

  const showStatus = (message, type = "") => {
    statusMessage.textContent = message;
    statusMessage.className = "status";

    if (type) {
      statusMessage.classList.add(type);
    }
  };

  const setLoading = (isLoading) => {
    const controls = form.querySelectorAll("input, button, textarea, select");

    controls.forEach((control) => {
      control.disabled = isLoading;
    });

    if (!isLoading && loadingText) {
      loadingText.textContent = `${MODES[getMode()].busy} files... Please wait.`;
    }

    if (!isLoading) {
      resetLoadingLines();
    }

    if (isLoading) {
      openBatchFolderBtn.classList.add("hidden");
    }

    document.body.classList.toggle("is-loading", isLoading);
    loadingOverlay.classList.toggle("hidden", !isLoading);
    loadingOverlay.setAttribute("aria-hidden", String(!isLoading));
  };

  const createDefaultLesson = (index) => String(index + 1);

  const createField = (labelText, input) => {
    const field = document.createElement("div");
    field.className = "lesson-field";

    const label = document.createElement("label");
    label.setAttribute("for", input.id);
    label.textContent = labelText;

    field.append(label, input);
    return field;
  };

  const renderFileList = () => {
    const isFixing = getMode() === "fix";
    const files = Array.from(fileInput.files || []);

    if (files.length === 0) {
      fileList.innerHTML = "";
      fileListContainer.classList.add("hidden");
      return;
    }

    fileListContainer.classList.remove("hidden");
    fileList.innerHTML = "";

    files.forEach((file, index) => {
      const row = document.createElement("div");
      row.className = "file-list-item";

      const fileName = document.createElement("div");
      fileName.className = "file-name";
      fileName.textContent = file.name;
      fileName.title = file.name;

      const lessonInput = document.createElement("input");
      lessonInput.id = `lesson-${index}`;
      lessonInput.type = "number";
      lessonInput.min = "1";
      lessonInput.step = "1";
      lessonInput.required = true;
      lessonInput.className = "lesson-input";
      lessonInput.dataset.fileIndex = String(index);
      lessonInput.value = createDefaultLesson(index);

      row.append(fileName);

      if (isFixing) {
        const dateInput = document.createElement("input");
        dateInput.id = `date-${index}`;
        dateInput.type = "date";
        dateInput.required = true;
        dateInput.className = "date-input";
        row.classList.add("with-date");
        row.append(createField("Date", dateInput));
      }

      row.append(createField("Lesson", lessonInput));
      fileList.append(row);
    });
  };

  /**
   * Fills the form from the selected MP3s. A shared field stays empty when the
   * files disagree or one of them does not contain it.
   */
  const prefillFromFiles = async () => {
    const files = Array.from(fileInput.files || []);
    const currentSelection = selectionId;
    submitButton.disabled = true;
    showStatus("Reading metadata...");

    try {
      const metadata = await electronAPI.readMetadata(files);
      if (currentSelection !== selectionId) {
        return;
      }

      Object.entries(sharedInputs).forEach(([field, input]) => {
        const values = new Set(metadata.map((entry) => entry[field] || ""));
        input.value = values.size === 1 ? [...values][0] : "";
      });
      metadata.forEach((entry, index) => {
        document.getElementById(`date-${index}`).value = entry.date || "";
        if (entry.lesson) {
          document.getElementById(`lesson-${index}`).value = entry.lesson;
        }
      });

      const unreadable = files.filter((_file, index) => metadata[index].error);
      showStatus(
        unreadable.length > 0
          ? `Could not read the metadata of: ${unreadable.map((file) => file.name).join(", ")}`
          : "",
        unreadable.length > 0 ? "error" : "",
      );
    } catch (error) {
      if (currentSelection === selectionId) {
        showStatus(`Error: ${error.message}`, "error");
      }
    } finally {
      if (currentSelection === selectionId) {
        submitButton.disabled = false;
      }
    }
  };

  const clearFiles = () => {
    selectionId += 1;
    submitButton.disabled = false;
    fileInput.value = "";
    renderFileList();
  };

  const applyMode = () => {
    const mode = MODES[getMode()];
    subtitle.textContent = mode.subtitle;
    fileInputLabel.textContent = mode.fileLabel;
    fileInput.accept = mode.accept;
    submitButton.textContent = mode.submit;
    openBatchFolderBtn.classList.add("hidden");
    clearFiles();
    showStatus("");
  };

  const getBatchItems = () => {
    const { isAccepted, fileTypeError } = MODES[getMode()];
    const files = Array.from(fileInput.files || []);
    const lessonInputs = Array.from(
      fileList.querySelectorAll(".lesson-input"),
    ).sort((a, b) => Number(a.dataset.fileIndex) - Number(b.dataset.fileIndex));

    const lessons = lessonInputs.map((input) => input.value.trim());

    if (files.length === 0) {
      return { error: "Please choose at least one recording." };
    }

    if (files.length > maxFileCount) {
      return { error: `You can upload up to ${maxFileCount} files.` };
    }

    if (files.some((file) => !isAccepted(file.name))) {
      return { error: fileTypeError };
    }

    if (lessonInputs.length !== files.length) {
      return { error: "Please provide a lesson value for each selected file." };
    }

    const parsedLessons = lessons.map((lessonValue) =>
      Number.parseInt(lessonValue, 10),
    );

    if (
      parsedLessons.some(
        (lesson) =>
          Number.isNaN(lesson) || lesson <= 0 || !Number.isInteger(lesson),
      )
    ) {
      return { error: "Lesson values must be positive whole numbers." };
    }

    const uniqueLessonCount = new Set(parsedLessons).size;
    if (uniqueLessonCount !== parsedLessons.length) {
      return { error: "Lesson values must be unique across all files." };
    }

    const dates = Array.from(
      fileList.querySelectorAll(".date-input"),
      (input) => input.value,
    );
    if (dates.includes("")) {
      return { error: "Please enter a valid date for each file." };
    }

    const items = files.map((file, index) => ({
      fileIndex: index,
      file,
      lesson: String(parsedLessons[index]),
      ...(dates.length > 0 && { date: dates[index] }),
    }));

    return { items };
  };

  modeInputs.forEach((input) => input.addEventListener("change", applyMode));

  fileInput.addEventListener("change", () => {
    selectionId += 1;
    submitButton.disabled = false;
    renderFileList();

    if ((fileInput.files || []).length > maxFileCount) {
      showStatus(`You can upload up to ${maxFileCount} files.`, "error");
      return;
    }

    showStatus("");

    const files = Array.from(fileInput.files || []);
    if (getMode() === "fix" && files.length > 0) {
      if (!files.every((file) => isMp3(file.name))) {
        showStatus(config.MP3_ONLY_ERROR, "error");
        return;
      }
      prefillFromFiles();
    }
  });

  openBatchFolderBtn.addEventListener("click", () => {
    electronAPI.openBatchFolder();
  });

  electronAPI.onConvertProgress((payload) => {
    const totalFiles = Number(payload?.totalFiles) || 0;
    const fileIndex = Number(payload?.fileIndex) || 0;
    const completedCount = Number(payload?.completedCount) || 0;
    const failedCount = Number(payload?.failedCount) || 0;
    const fileProgress = Math.round(
      Math.max(0, Math.min(100, Number(payload?.fileProgress) || 0)),
    );
    const lineIndex = loadingLineStates.findIndex(
      (lineState) => lineState.fileIndex === fileIndex,
    );

    if (lineIndex >= 0) {
      loadingLineStates[lineIndex].progress = fileProgress;
      loadingLineStates[lineIndex].done = fileProgress >= 100;
    }

    renderLoadingLines();

    const allFinished =
      totalFiles > 0 && completedCount + failedCount === totalFiles;
    const summaryLine = `Done: ${completedCount}/${totalFiles}${failedCount ? `, Failed: ${failedCount}` : ""}`;

    if (loadingText) {
      loadingText.textContent = `${MODES[getMode()].busy} ${totalFiles} file${totalFiles === 1 ? "" : "s"}...`;
    }

    if (loadingSummary) {
      loadingSummary.textContent = allFinished ? summaryLine : "";
    }

    showStatus(
      allFinished ? summaryLine : `${MODES[getMode()].busy} files...`,
    );
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();

    const isFixing = getMode() === "fix";
    const mode = MODES[getMode()];
    const { items, error: batchError } = getBatchItems();
    const teacherAbbr = teacherInput.value.trim();
    const teacherName = teacherNameInput.value.trim();
    const city = cityInput.value.trim();
    const cityName = cityNameInput.value.trim();
    const subject = subjectInput.value.trim();
    const subjectName = subjectNameInput.value.trim();
    const parallelWorkers = Math.max(
      1,
      Math.min(
        10,
        Number.parseInt(parallelWorkersInput.value, 10) ||
          config.MINIMUM_PARALLEL_WORKERS,
      ),
    );

    if (batchError) {
      showStatus(batchError, "error");
      return;
    }

    if (
      !teacherAbbr ||
      !teacherName ||
      !city ||
      !cityName ||
      !subject ||
      !subjectName
    ) {
      showStatus("Please fill all input fields.", "error");
      return;
    }

    try {
      setLoading(true);
      console.log(`[Renderer] ${mode.busy} files`);
      loadingLineStates = items.map((item) => ({
        fileIndex: Number(item.fileIndex),
        fileName: item.file.name,
        progress: 0,
        done: false,
      }));
      renderLoadingLines();
      if (loadingText) {
        loadingText.textContent = `${mode.busy} ${items.length} file${items.length === 1 ? "" : "s"}...`;
      }
      if (loadingSummary) {
        loadingSummary.textContent = "";
      }
      showStatus(`${mode.busy} files...`);

      const runBatch = isFixing
        ? electronAPI.updateMetadata
        : electronAPI.convertBatch;
      const response = await runBatch(
        items,
        {
          teacher: teacherAbbr,
          teacherName,
          city,
          cityName,
          subject,
          subjectName,
        },
        parallelWorkers,
      );

      console.log(
        "[Renderer.js] Received response from main process:",
        response,
      );

      if (!response || response.hasErrors) {
        showStatus(
          `Error: ${response?.error || mode.failure}`,
          "error",
        );
        return;
      }

      const convertedCount = (response.converted || []).length;
      const failedCount = (response.failed || []).length;

      if (convertedCount > 0) {
        openBatchFolderBtn.classList.remove("hidden");
        if (isFixing) {
          // The selected files were replaced, so the selection is outdated.
          clearFiles();
        }
      }

      if (failedCount > 0) {
        const failedNames = response.failed
          .map((item) => `${item.fileName}: ${item.error}`)
          .join(" | ");
        showStatus(
          `${mode.done} ${convertedCount}/${items.length} files in ${response.timeTaken} seconds. Failed ${failedCount}: ${failedNames}`,
          "error",
        );
        return;
      }

      showStatus(
        `${mode.success}: ${convertedCount}/${items.length} files in ${response.timeTaken} seconds!`,
        "success",
      );
    } catch (error) {
      showStatus(
        `Error: ${error.message || "Unexpected error."}`,
        "error",
      );
    } finally {
      setLoading(false);
      console.log("[Renderer] Finished");
    }
  });
});
