import { useEffect, useRef } from "react";
import { ChartNoAxesCombined, History, Map, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import BoundaryControls from "../../components/watershed/BoundaryControls";
import ResultSummary from "../../components/watershed/ResultSummary";
import SavedReports from "../../components/watershed/SavedReports";
import { useMenu } from "../../stores/menuContext";
import Tooltip from "@mui/material/Tooltip";
import type { Report } from "../../types/watershed";

const SECTIONS = [
  { value: "analysis", label: "Analysis", icon: Map },
  { value: "history", label: "History", icon: History },
  { value: "result", label: "Result", icon: ChartNoAxesCombined },
] as const;
export type WatershedSection = (typeof SECTIONS)[number]["value"];

export default function SideNav({
  section,
  onSectionChange,
  selections,
  busy,
  name,
  setName,
  // setMessage,
  selectFile,
  clearBoundary,
  clearResult,
  updateSelections,
  selectionsRef,
  analyze,
  // message,
  results,
  account,
  reportId,
  sessionLoading,
  previewChecking,
  openPreview,
  history,
  historyBusy,
  changeHistoryPage,
  authenticated,
  logout,
  getSavedReport,
  renameReport,
  deleteReport,
}: {
  section: WatershedSection;
  onSectionChange: (section: WatershedSection) => void;
  selections: any;
  busy: boolean;
  name: string;
  setName: (name: string) => void;
  // setMessage: (message: string) => void;
  selectFile: (file: File | undefined) => void;
  clearBoundary: () => void;
  clearResult: () => void;
  updateSelections: (selections: any[], flag: boolean) => void;
  selectionsRef: React.RefObject<any[]>;
  analyze: () => Promise<void>;
  // message: string;
  results: any;
  account: { username: string; email: string } | null;
  reportId: string | null;
  sessionLoading: boolean;
  previewChecking: boolean;
  openPreview: () => void;
  history: { reports: any[]; page: number; totalPages: number };
  historyBusy: boolean;
  changeHistoryPage: (page: number) => Promise<void>;
  authenticated: (user: any) => void;
  logout: () => Promise<void>;
  getSavedReport: (id: string) => Promise<void>;
  renameReport: (report: Report, name: string) => Promise<string | null>;
  deleteReport: (id: string) => void;
}) {
  const { dmgAssessmentOpen, toggleDmgAssessment } = useMenu();
  const resultSection = useRef<HTMLDivElement>(null);
  const historyButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (dmgAssessmentOpen && section === "result") {
      resultSection.current?.focus();
    }
  }, [dmgAssessmentOpen, section]);

  return (
    <>
      {dmgAssessmentOpen && (
        <aside className="w-[410px] flex-[0_0_410px] overflow-y-auto compact:w-full compact:flex-auto compact:overflow-visible compact:pb-16 print:w-full print:overflow-visible">
          <header className="border-b border-[#dce5e8] bg-[#103c47] px-6 py-[22px] text-white ">
            {/* <div className="flex justify-between items-center"> */}
            <span className="text-[.7rem] font-semibold tracking-[.16em] text-[#83d2cb] ">
              Antarikchya Disaster Protocol
            </span>
            {/* <button
                title="Minimize"
                className="
                  rounded-sm p-1  text-white/80
                  transition hover:bg-slate-600 hover:text-white/90
                "
                onClick={() => toggleDmgAssessment()}
              >
                <X size={19} />
              </button> */}
            {/* </div> */}

            <h1 className="my-2 text-[1.65rem] font-bold">Damage Assessment</h1>
            <p className="mt-2 mb-3 text-[.87rem] leading-[1.5] text-[#c6dce0]">
              Explore population, land cover, buildings and administrative
              units.
            </p>
            <div
              role="group"
              aria-label="Damage assessment sections"
              className="mt-4 flex gap-1 rounded-lg bg-[#edf3f3] p-1 print:hidden"
            >
              {SECTIONS.filter((item) => item.value !== "result" || results).map(
                (item) => (
                  <button
                    key={item.value}
                    ref={item.value === "history" ? historyButton : undefined}
                    type="button"
                    aria-pressed={section === item.value}
                    aria-controls={`watershed-${item.value}-section`}
                    disabled={
                      busy || historyBusy || sessionLoading || previewChecking
                    }
                    onClick={() => onSectionChange(item.value)}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      section === item.value
                        ? "bg-white text-[#12776f] shadow-sm"
                        : "text-[#60777b] enabled:hover:text-[#183c40]"
                    }`}
                  >
                    <item.icon size={14} aria-hidden="true" />
                    {item.label}
                  </button>
                ),
              )}
            </div>
          </header>
          {/* {children} */}
          <>
            <div
              id="watershed-analysis-section"
              hidden={section !== "analysis"}               //* Hide this section if it's not the analysis section clicked on DamageAssesment SideNav 
              className="print:hidden"
            >
              <BoundaryControls
                selections={selections}
                busy={busy} //* whether an analysis is in progress
                name={name} //* name of the report initially empty if new
                onNameChange={setName} //* called when the report name changes and updates setName state
                onFile={(selected) => void selectFile(selected)} //* called when a polygon file is selected and sends to server for file to geometry
                onClear={clearBoundary} //* called to clear the polygon from the map
                onRemove={(index) => {
                  // setMessage("");
                  updateSelections(
                    selectionsRef.current.filter((_, i) => i !== index),
                    false,
                  );
                }}
                onAnalyze={() => void analyze()} //* called to analyze the polygon
              />
            </div>
            {/* {message && (
              <p
                role="alert"
                className="mt-2 mb-3 border-b mx-2 rounded-md bg-[#fff1ef] p-2.5 text-[.87rem] leading-[1.5] text-[#a33432] [overflow-wrap:anywhere]"
              >
                {message}
              </p>
            )} */}
            {/* //? Display the watershed result section if results are available (for both analysis result and history result) */}
            {results && (
              <div
                ref={resultSection}
                id="watershed-result-section"
                role="region"
                aria-label="Watershed result"
                tabIndex={-1}
                className={
                  section === "result" ? "print:block" : "hidden print:block"
                }
              >
                {/* <div className="flex justify-end px-5 pt-4 print:hidden ">
                  <Button
                    variant="secondary"
                    size="small"
                    aria-label="Clear result"
                    disabled={
                      busy || historyBusy || sessionLoading || previewChecking
                    }
                    onClick={() => {
                      clearResult();
                      historyButton.current?.focus();
                    }}
                  >
                    Clear
                  </Button>
                </div> */}
                <ResultSummary
                  results={results}
                  user={account?.username ?? null}
                  reportId={reportId}
                  busy={busy || historyBusy || sessionLoading || previewChecking}
                  onClick={() => void clearResult()}
                  onSave={() => void analyze()}
                  onPreview={openPreview}
                />
              </div>
            )}

            <div
              id="watershed-history-section"
              hidden={section !== "history"}            //* Hide this section if it's not the history section clicked on DamageAssesment SideNav 
              className="print:hidden"
            >
              <SavedReports
                key={account?.email ?? "signed-out"}
                user={account?.username ?? null}
                reports={history.reports}
                page={history.page}
                totalPages={history.totalPages}
                busy={busy || historyBusy || sessionLoading}
                onPageChange={(page) => void changeHistoryPage(page)}
                onAuthenticated={authenticated}
                onLogout={() => void logout()}
                onOpen={(id) => void getSavedReport(id)}
                onRename={renameReport}
                onDelete={(id) => void deleteReport(id)}
              />
            </div>
          </>
        </aside>
      )}
      <Tooltip
        title={dmgAssessmentOpen ? "Minimize" : "Damage Assessment Panel"}
        arrow
        placement="right"
        slotProps={{ popper: { sx: { zIndex: 10000 } } }}
      >
        <button
          type="button"
          aria-label={dmgAssessmentOpen ? "Minimize damage assessment panel" : "Open damage assessment panel"}
          aria-expanded={dmgAssessmentOpen}
          className={`absolute rounded-sm  bg-white hover:bg-slate-100 hover:text-[#183c40] ${
            dmgAssessmentOpen ? "left-105.5 top-3" : "left-3 top-3"
          } p-1.5 z-999 cursor-pointer compact:fixed compact:left-4 compact:top-auto compact:bottom-4 compact:rounded-lg compact:p-3 compact:shadow-lg`}
          onClick={() => toggleDmgAssessment()}
        >
          {dmgAssessmentOpen ? (
            <PanelLeftClose size={18} />
          ) : (
            <PanelLeftOpen size={18} />
          )}
        </button>
      </Tooltip>
    </>
  );
}
