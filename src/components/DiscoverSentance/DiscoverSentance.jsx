import { useEffect, useState, useRef } from "react";
import ServerErrorScreen from "../ServerErrorScreen/ServerErrorScreen";
import CircularProgress from "@mui/material/CircularProgress";
import Box from "@mui/material/Box";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { useNavigate } from "react-router-dom";
import axios from "../../../node_modules/axios/index";
// import elephant from "../../assets/images/elephant.svg";
import {
  callConfetti,
  getLocalData,
  sendTestRigScore,
  setLocalData,
} from "../../utils/constants";
import WordsOrImage from "../Mechanism/WordsOrImage";
import { uniqueId } from "../../services/utilService";
import useSound from "use-sound";
import LevelCompleteAudio from "../../assets/audio/levelComplete.wav";
import config from "../../utils/urlConstants.json";
import { MessageDialog } from "../Assesment/Assesment";
import {
  Log,
  impression as telemetryImpression,
} from "../../services/telemetryService";
import usePreloadAudio from "../../hooks/usePreloadAudio";
import {
  addLesson,
  addPointer,
  fetchUserPoints,
  createLearnerProgress,
} from "../../services/orchestration/orchestrationService";
import {
  fetchGetSetResult,
  callEngagementPredictor,
  clearInteractions,
} from "../../services/learnerAi/learnerAiService";
import {
  fetchAssessmentData,
  fetchPaginatedContent,
} from "../../services/content/contentService";
import DiscoverSentencePreview from "./DiscoverSentencePreview";
import {
  getInitialSetTag,
  collectionForSet,
  categoryToContentType,
  resolveAfterSetComplete,
  DISCOVERY_SET_FLOW_STORAGE,
} from "../../utils/discoverSetFlow";
import { getUiStrings } from "../../constants/strings";

const SpeakSentenceComponent = () => {
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const navigate = useNavigate();
  const [showDemo, setShowDemo] = useState(false);
  const [recordedAudio, setRecordedAudio] = useState("");
  const [voiceText, setVoiceText] = useState("");
  const [storyLine, setStoryLine] = useState(0);
  const [assessmentResponse, setAssessmentResponse] = useState(undefined);
  const [currentContentType, setCurrentContentType] = useState("");
  const [currentCollectionId, setCurrentCollectionId] = useState("");
  const [voiceAnimate, setVoiceAnimate] = useState(false);
  const [points, setPoints] = useState(0);
  const [questions, setQuestions] = useState([]);
  const [enableNext, setEnableNext] = useState(false);
  const [assesmentCount, setAssesmentcount] = useState(0);
  const [initialAssesment, setInitialAssesment] = useState(true);
  const [disableScreen, setDisableScreen] = useState(false);
  // const [play] = useSound(LevelCompleteAudio);
  const [openMessageDialog, setOpenMessageDialog] = useState("");
  const [totalSyllableCount, setTotalSyllableCount] = useState("");
  const [isNextButtonCalled, setIsNextButtonCalled] = useState(false);
  const [interactions, setInteractions] = useState([]);
  const interactionsRef = useRef([]);
  const [discoveryHistory, setDiscoveryHistory] = useState([]);
  const [currentSetTag, setCurrentSetTag] = useState("");
  const discoveryHistoryRef = useRef([]);
  const [questionsReady, setQuestionsReady] = useState(false);
  const [fetchError, setFetchError] = useState(false);
  const [pendingLetterHuntNav, setPendingLetterHuntNav] = useState(false);
  // Guard: fire discovery IMPRESSION only once even if effect re-runs
  const impressionFiredRef = useRef(false);

  const levelCompleteAudioSrc = usePreloadAudio(LevelCompleteAudio);
  const sessionId = getLocalData("sessionId");
  const ui = getUiStrings(getLocalData("lang"));

  const callConfettiAndPlay = () => {
    let audio = new Audio(levelCompleteAudioSrc);
    audio.play();
    callConfetti();
    window.telemetry?.syncEvents && window.telemetry.syncEvents();
  };

  // Fire IMPRESSION once when discovery sentences screen first loads
  useEffect(() => {
    if (impressionFiredRef.current) return;
    impressionFiredRef.current = true;
    localStorage.setItem("currentStep", "discovery");
    telemetryImpression(
      {
        pageid: "discovery",
        subtype: "start",
        uri: "/discover",
        visits: [
          {
            objid: "discovery",
            objtype: "DiscoveryFlow",
            section: "sentences",
            duration: 0,
          },
        ],
      },
      "ET"
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (questions?.length) setAssesmentcount(assesmentCount + 1);
  }, [questions]);

  useEffect(() => {
    if (questions?.length && !initialAssesment && currentQuestion === 0) {
      setDisableScreen(true);
      callConfettiAndPlay();
      setTimeout(() => {
        // alert();
        setOpenMessageDialog({
          message: ui.ASSESSMENT_COMPLETE_ASSESSMENT.replace(
            "{count}",
            assesmentCount
          ),
        });
        // setDisableScreen(false);
      }, 1200);
    }
  }, [currentQuestion]);

  useEffect(() => {
    if (!localStorage.getItem("contentSessionId")) {
      fetchUserPoints()
        .then((points) => {
          setPoints(points);
        })
        .catch((error) => {
          console.error("Error fetching user points:", error);
          setPoints(0);
        });
    }
  }, []);

  useEffect(() => {
    if (questions?.length) {
      const oldSubSessionId = getLocalData("sub_session_id");
      const newSubSessionId = uniqueId();
      setLocalData("sub_session_id", newSubSessionId);

      // Clear interactions for old sub session if it exists
      if (oldSubSessionId) {
        clearInteractions(oldSubSessionId);
      }

      setInteractions([]);
      interactionsRef.current = [];
    }
  }, [questions]);

  useEffect(() => {
    interactionsRef.current = interactions;
  }, [interactions]);

  useEffect(() => {
    discoveryHistoryRef.current = discoveryHistory;
  }, [discoveryHistory]);

  async function loadDiscoveryNextSet(newHistory, assessmentData) {
    const lang = getLocalData("lang");
    const resolved = resolveAfterSetComplete(newHistory);
    if (resolved.type === "invalid") {
      navigate("/discover-end");
      return;
    }
    if (resolved.type === "terminal") {
      if (
        resolved.towre &&
        (lang === "te" ||
          lang === "en" ||
          lang === "kn" ||
          lang === "hi" ||
          lang === "ne")
      ) {
        navigate("/towre-flow");
      } else {
        navigate("/discover-end");
      }
      return;
    }
    const nextCol = collectionForSet(assessmentData, resolved.setTag);
    if (!nextCol?.collectionId) {
      console.error("No collection for set", resolved.setTag);
      navigate("/discover-end");
      return;
    }
    const ct = categoryToContentType(nextCol.category);
    if (ct === "Char") {
      sessionStorage.setItem(
        DISCOVERY_SET_FLOW_STORAGE.STATE,
        JSON.stringify({
          history: newHistory,
          pendingCharSetTag: resolved.setTag,
        })
      );
      sessionStorage.setItem(
        DISCOVERY_SET_FLOW_STORAGE.CHAR_SESSION,
        JSON.stringify({
          collectionId: nextCol.collectionId,
          storyTitle: nextCol.name || "",
        })
      );
      setPendingLetterHuntNav(true);
      setDisableScreen(true);
      callConfettiAndPlay();
      setTimeout(() => {
        setOpenMessageDialog({
          message: ui.ASSESSMENT_COMPLETE_ASSESSMENT.replace(
            "{count}",
            assesmentCount
          ),
        });
      }, 1200);
      return;
    }
    const resPagination = await fetchPaginatedContent(nextCol.collectionId, 5);
    setCurrentContentType(ct);
    setTotalSyllableCount(resPagination?.totalSyllableCount);
    setCurrentCollectionId(nextCol.collectionId);
    setLocalData("storyTitle", nextCol.name);
    setCurrentQuestion(0);
    setQuestions([...(resPagination?.data || [])]);
    setInteractions([]);
    interactionsRef.current = [];
    setCurrentSetTag(resolved.setTag);
    sessionStorage.setItem(
      DISCOVERY_SET_FLOW_STORAGE.STATE,
      JSON.stringify({ history: newHistory, pendingCharSetTag: null })
    );
  }

  async function initDiscoveryFromSet4(
    resAssessment,
    isCancelled = () => false
  ) {
    setAssessmentResponse(resAssessment);
    const initialTag = getInitialSetTag();
    const col = collectionForSet(resAssessment, initialTag);
    if (!col?.collectionId) {
      console.error("No collection ID found for discovery set4.");
      return false;
    }
    const resPagination = await fetchPaginatedContent(col.collectionId, 5);
    // a cancelled (stale) run must not overwrite the state of a newer run
    if (isCancelled()) return false;
    setCurrentContentType(categoryToContentType(col.category));
    setTotalSyllableCount(resPagination?.totalSyllableCount);
    setCurrentCollectionId(col.collectionId);
    setLocalData("storyTitle", col.name);
    setQuestions([...(resPagination?.data || [])]);
    setCurrentSetTag(initialTag);
    setDiscoveryHistory([]);
    discoveryHistoryRef.current = [];
    sessionStorage.setItem(
      DISCOVERY_SET_FLOW_STORAGE.STATE,
      JSON.stringify({ history: [], pendingCharSetTag: null })
    );
    return true;
  }

  const handleInteractionComplete = (interactionData) => {
    if (interactionData) {
      setInteractions((prev) => {
        const updated = [...prev, interactionData];
        interactionsRef.current = updated;
        return updated;
      });
    }
  };

  useEffect(() => {
    if (voiceText === "error") {
      // alert("");
      setOpenMessageDialog({
        message: ui.VOICE_COULD_NOT_HEAR_AGAIN,
        isError: true,
      });
      setVoiceText("");
      setEnableNext(false);
    }
    if (voiceText === "profanity") {
      setOpenMessageDialog({
        message: ui.VOICE_PROMPT_SPEAK_APPROPRIATELY,
        severity: "warning",
        isError: true,
      });
      setVoiceText("");
      setEnableNext(false);
    }
    if (voiceText == "success") {
      // go_to_result(voiceText);
      setVoiceText("");
    }
    //eslint-disable-next-line
  }, [voiceText]);

  const handleNext = async () => {
    setIsNextButtonCalled(true);
    setEnableNext(false);

    try {
      const lang = getLocalData("lang");

      // await axios.post(
      //   `${process.env.REACT_APP_LEARNER_AI_ORCHESTRATION_HOST}/${config.URLS.ADD_LESSON}`,
      //   {
      //     userId: localStorage.getItem("virtualId"),
      //     sessionId: localStorage.getItem("sessionId"),
      //     milestone: `discoveryList/discovery/${currentCollectionId}`,
      //     lesson: localStorage.getItem("storyTitle"),
      //     progress: ((currentQuestion + 1) * 100) / questions.length,
      //     language: lang,
      //     milestoneLevel: "m0",
      //   }
      // );

      if (currentQuestion < questions.length - 1) {
        setCurrentQuestion(currentQuestion + 1);
      } else if (currentQuestion === questions.length - 1) {
        const sub_session_id = getLocalData("sub_session_id");
        const isThirdDiscoverySet = discoveryHistoryRef.current.length === 2;
        const getSetResultRes = await fetchGetSetResult(
          sub_session_id,
          currentContentType,
          currentCollectionId,
          totalSyllableCount,
          currentSetTag || undefined,
          isThirdDiscoverySet
        );

        // Call engagement predictor after getsetresult
        // Interactions are automatically retrieved from localStorage
        callEngagementPredictor(sub_session_id);

        if (!(localStorage.getItem("contentSessionId") !== null)) {
          let point = 1;
          let milestone = "m0";

          if (point !== 1) {
            if (process.env.REACT_APP_IS_APP_IFRAME === "true") {
              navigate("/");
            } else {
              navigate("/discover-start");
            }
            return;
          }

          try {
            const result = await addPointer(point, milestone);
            const awardedPoints = result?.result?.points;
            if (awardedPoints !== 1) {
              if (process.env.REACT_APP_IS_APP_IFRAME === "true") {
                navigate("/");
              } else {
                navigate("/discover-start");
              }
              return;
            }
            setPoints(result?.result?.totalLanguagePoints || 0);
          } catch (error) {
            setPoints(0);
            console.error("Error adding points:", error);
          }
        } else {
          sendTestRigScore(5);
          // setPoints(localStorage.getItem("currentLessonScoreCount"));
        }

        setInitialAssesment(false);
        const { data: getSetData } = getSetResultRes;
        const data = JSON.stringify(getSetData);
        Log(data, "discovery", "ET");
        if (process.env.REACT_APP_POST_LEARNER_PROGRESS === "true") {
          try {
            const milestoneLevel = getSetData?.currentLevel;
            const result = await createLearnerProgress(
              sub_session_id,
              milestoneLevel
            );
          } catch (error) {
            console.error("Error creating learner progress:", error);
          }
        }

        const passFail = getSetData.sessionResult === "pass" ? "pass" : "fail";
        const newHistory = [
          ...discoveryHistoryRef.current,
          { setTag: currentSetTag, result: passFail },
        ];
        setDiscoveryHistory(newHistory);
        discoveryHistoryRef.current = newHistory;
        sessionStorage.setItem(
          DISCOVERY_SET_FLOW_STORAGE.STATE,
          JSON.stringify({ history: newHistory, pendingCharSetTag: null })
        );
        const completedSets = newHistory.length;
        const discoveryProgress = Math.min(
          Math.round((completedSets / 3) * 100),
          100
        );
        await addLesson({
          sessionId,
          milestone: `discovery`,
          lesson: "0",
          progress: discoveryProgress,
          language: lang,
          milestoneLevel: "m0",
        });
        const resolvedNext = resolveAfterSetComplete(newHistory);
        if (resolvedNext.type === "terminal" && getSetData?.currentLevel) {
          await addLesson({
            sessionId,
            milestone: `practice`,
            lesson: "0",
            progress: 0,
            language: lang,
            milestoneLevel: getSetData.currentLevel,
          });
        }
        await loadDiscoveryNextSet(newHistory, assessmentResponse);
      }
    } catch (error) {
      console.error(error);
    }
  };

  useEffect(() => {
    if (questionsReady) return;
    let cancelled = false;
    // set4 loaded -> show questions; nothing loaded -> error screen (with retry)
    const markSet4Ready = (loaded) => {
      if (cancelled) return;
      if (loaded) setQuestionsReady(true);
      else setFetchError(true);
    };
    // errors are handled inside (try/catch), so the returned promise is intentionally not awaited
    void (async () => {
      try {
        const lang = getLocalData("lang");

        const charRaw = sessionStorage.getItem(
          DISCOVERY_SET_FLOW_STORAGE.CHAR_RESULT
        );
        if (charRaw) {
          let charRes;
          try {
            charRes = JSON.parse(charRaw);
          } catch {
            sessionStorage.removeItem(DISCOVERY_SET_FLOW_STORAGE.CHAR_RESULT);
            const resAssessment = await fetchAssessmentData(lang);
            if (cancelled) return;
            markSet4Ready(
              await initDiscoveryFromSet4(resAssessment, () => cancelled)
            );
            return;
          }

          let mergedHistory;
          try {
            const resAssessment = await fetchAssessmentData(lang);
            if (cancelled) return;
            // clear only in the run that resumes (dev StrictMode runs this effect twice)
            sessionStorage.removeItem(DISCOVERY_SET_FLOW_STORAGE.CHAR_RESULT);
            const stateRaw = sessionStorage.getItem(
              DISCOVERY_SET_FLOW_STORAGE.STATE
            );
            if (stateRaw) {
              try {
                const state = JSON.parse(stateRaw);
                const pending = state.pendingCharSetTag;
                if (pending) {
                  const passFail =
                    charRes.sessionResult === "pass" ? "pass" : "fail";
                  mergedHistory = [
                    ...(state.history || []),
                    { setTag: pending, result: passFail },
                  ];
                }
              } catch {
                /* invalid STATE; fall through to set4 */
              }
            }
            if (!mergedHistory) {
              markSet4Ready(
                await initDiscoveryFromSet4(resAssessment, () => cancelled)
              );
              return;
            }
            if (cancelled) return;
            setAssessmentResponse(resAssessment);
            setDiscoveryHistory(mergedHistory);
            discoveryHistoryRef.current = mergedHistory;
            sessionStorage.setItem(
              DISCOVERY_SET_FLOW_STORAGE.STATE,
              JSON.stringify({
                history: mergedHistory,
                pendingCharSetTag: null,
              })
            );
            await loadDiscoveryNextSet(mergedHistory, resAssessment);
          } catch (e) {
            console.error("Discovery char resume error:", e);
            const resAssessment = await fetchAssessmentData(lang);
            if (!cancelled) {
              // restarting from set4, so drop the char result too (reload then takes the normal path)
              sessionStorage.removeItem(DISCOVERY_SET_FLOW_STORAGE.CHAR_RESULT);
              markSet4Ready(
                await initDiscoveryFromSet4(resAssessment, () => cancelled)
              );
            }
          }
          return;
        }

        const resAssessment = await fetchAssessmentData(lang);
        if (cancelled) return;
        markSet4Ready(
          await initDiscoveryFromSet4(resAssessment, () => cancelled)
        );
      } catch (error) {
        console.error("Error fetching data:", error);
        if (!cancelled) setFetchError(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fetchError]);

  const handleBack = () => {
    const destination =
      process.env.REACT_APP_IS_APP_IFRAME === "true" ? "/" : "/discover-start";
    navigate(destination);
    // if (process.env.REACT_APP_IS_APP_IFRAME === 'true') {
    //   navigate("/");
    // } else {
    //   navigate("/discover-start")
    // }
  };

  useEffect(() => {
    localStorage.setItem("mechanism_id", "");

    // Always show demo when entering discovery page
    setShowDemo(true);
  }, []);

  const handleDemoComplete = () => {
    // Demo completed, now show the actual game
    setShowDemo(false);
  };

  const handleDemoBack = () => {
    const destination =
      process.env.REACT_APP_IS_APP_IFRAME === "true" ? "/" : "/discover-start";
    navigate(destination);
  };

  if (showDemo) {
    return (
      <DiscoverSentencePreview
        onStartGame={handleDemoComplete}
        onBack={handleDemoBack}
      />
    );
  }

  if (fetchError) {
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100dvh",
          gap: 2,
          px: 3,
          textAlign: "center",
        }}
      >
        <ServerErrorScreen
          onRetry={() => {
            setFetchError(false);
            setQuestionsReady(false);
          }}
        />
      </Box>
    );
  }

  if (!questionsReady) {
    return (
      <Box
        sx={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          height: "100dvh",
          gap: 2,
        }}
      >
        <CircularProgress size={48} sx={{ color: "#FF730E" }} />
        <Typography
          sx={{
            fontFamily: "Quicksand",
            fontWeight: 600,
            color: "#555",
            fontSize: "18px",
          }}
        >
          {ui.LOADING_FETCHING_DETAILS}
        </Typography>
      </Box>
    );
  }

  return (
    <>
      {!!openMessageDialog && (
        <MessageDialog
          message={openMessageDialog.message}
          closeDialog={() => {
            setOpenMessageDialog("");
            setDisableScreen(false);
            if (pendingLetterHuntNav) {
              setPendingLetterHuntNav(false);
              navigate("/letter-hunt");
            }
          }}
          isError={openMessageDialog.isError}
          dontShowHeader={openMessageDialog.dontShowHeader}
        />
      )}
      <WordsOrImage
        {...{
          background: "linear-gradient(45deg, #FF730E 30%, #FFB951 90%)",
          header:
            questions[currentQuestion]?.contentType === "image"
              ? ui.PRACTICE_GUESS_IMAGE
              : `${ui.PRACTICE_SPEAK_BELOW} ${questions[currentQuestion]?.contentType}`,
          words: questions[currentQuestion]?.contentSourceData?.[0]?.text,
          contentType: currentContentType,
          contentId: questions[currentQuestion]?.contentId,
          setVoiceText,
          setRecordedAudio,
          setVoiceAnimate,
          storyLine,
          handleNext,
          type: questions[currentQuestion]?.contentType,
          // image: elephant,
          enableNext,
          showTimer: false,
          points,
          steps: questions?.length,
          currentStep: currentQuestion + 1,
          isDiscover: true,
          callUpdateLearner: true,
          disableScreen,
          handleBack,
          setEnableNext,
          isNextButtonCalled,
          setIsNextButtonCalled,
          setOpenMessageDialog,
          onInteractionComplete: handleInteractionComplete,
        }}
      />
    </>
  );
};

export default SpeakSentenceComponent;
